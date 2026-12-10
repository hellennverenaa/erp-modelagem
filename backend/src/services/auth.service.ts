import axios, { AxiosError } from 'axios';
import jwt from 'jsonwebtoken';
import { AppDataSource } from '../config/database';
import { Usuario } from '../entities/Usuario';
import { Perfil } from '../entities/Perfil';
import { ehPerfilAdminAutomacao, PERFIL_ADMIN_AUTOMACAO, USUARIOS_ADMIN_AUTOMACAO } from '../config/rbac.constants';
import { obterPermissoesGlobais, usuarioPodeInterromperSla } from './rbac.service';
import { Planta } from '../entities/Planta';
import { logger } from '../config/logger';
import { garantirSetoresOperacionaisPlantas } from './setor.service';
import { FORBIDDEN_PLANT_SCOPE_CODE, isMultiPlantaAdmin, PlantaScopeError } from '../middlewares/planta-scope';

const LEGACY_UNIT_CODE = 'SEST';
const HIDDEN_UNIT_CODES = new Set(['IVT']);
const EXTERNAL_BLOCKED_CODES = new Set([
  'REGISTRATION_PENDING',
  'REGISTRATION_REJECTED',
  'PASSWORD_CHANGE_REQUIRED',
]);

export function normalizarCodigoUnidade(value?: string | null): string {
  return String(value ?? '').trim().toUpperCase();
}

export function ehUnidadeLegada(unidade?: string | null): boolean {
  return normalizarCodigoUnidade(unidade || LEGACY_UNIT_CODE) === LEGACY_UNIT_CODE;
}

export interface UnidadeDisponivel {
  id: string;
  codigo: string;
  nome: string;
}

export interface UnidadesDisponiveisResult {
  unidades: UnidadeDisponivel[];
  externalCatalogUnavailable: boolean;
}

export interface SsoLoginResult {
  token: string;
  setCookies: string[];
  usuario: {
    id: string;
    nomeCompleto: string;
    usuario: string;
    cargo: string;
    email: string | null;
    ativo: boolean;
    perfilId: string;
    perfilNome: string | null;
    permissoes: Record<string, boolean>;
    podeInterromperSla: boolean;
    acessoMultiPlanta: boolean;
    setorId: string | null;
    plantaId: string;
    plantaCodigo: string | null;
    plantaNome: string | null;
    gestorId: string | null;
    ultimoAcesso: string | undefined;
    createdAt: string;
    updatedAt: string;
  };
}

export class AuthError extends Error {
  public statusCode: number;
  public code: string;
  public details?: any;

  constructor(message: string, statusCode: number = 500, code: string = 'AUTH_ERROR', details?: any) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class AuthService {
  private static readonly sessionCookieNames = new Set(['token', 'refreshToken']);

  /**
   * Obtém a URL do serviço de autenticação legado (Zero Hardcode).
   */
  private static getAuthServiceUrl(): string {
    const authServiceUrl = process.env.DASS_AUTH_URL;
    if (!authServiceUrl) {
      throw new AuthError(
        'A variável de ambiente DASS_AUTH_URL não está configurada.',
        500,
        'AUTH_SERVICE_URL_MISSING'
      );
    }
    return authServiceUrl;
  }

  private static filtrarCookiesSessao(cookies: unknown): string[] {
    const values = Array.isArray(cookies)
      ? cookies
      : typeof cookies === 'string'
        ? [cookies]
        : [];

    return values.filter((cookie): cookie is string => {
      if (typeof cookie !== 'string') return false;
      const separator = cookie.indexOf('=');
      if (separator < 1) return false;
      return this.sessionCookieNames.has(cookie.slice(0, separator).trim());
    });
  }

  private static filtrarCookieHeader(cookieHeader?: string): string | undefined {
    if (!cookieHeader) return undefined;

    const cookies = cookieHeader.split(';').flatMap((part) => {
      const separator = part.indexOf('=');
      if (separator < 1) return [];

      const name = part.slice(0, separator).trim();
      const value = part.slice(separator + 1).trim();
      return this.sessionCookieNames.has(name) ? [`${name}=${value}`] : [];
    });

    return cookies.length ? cookies.join('; ') : undefined;
  }

  private static extrairCookiesSessao(headers: any): string[] {
    return this.filtrarCookiesSessao(headers?.['set-cookie']);
  }

  private static extrairCodigosExternos(payload: unknown): Set<string> {
    const source = Array.isArray(payload)
      ? payload
      : (payload as any)?.items ?? (payload as any)?.data?.items ?? (payload as any)?.data ?? [];

    if (!Array.isArray(source)) return new Set();

    const codes = new Set<string>();
    for (const item of source) {
      if (typeof item === 'string') {
        const code = normalizarCodigoUnidade(item);
        if (code) codes.add(code);
        continue;
      }
      if (item && typeof item === 'object') {
        const raw = (item as any).codigo ?? (item as any).code ?? (item as any).unidade;
        const code = normalizarCodigoUnidade(raw);
        if (code) codes.add(code);
      }
    }
    return codes;
  }

  /**
   * Lista as unidades disponíveis para login interseccionando as plantas ativas no ERP
   * com o catálogo externo do DASS Identidades (mantendo SEST sempre disponível quando ativa).
   */
  public static async listarUnidadesDisponiveis(): Promise<UnidadesDisponiveisResult> {
    if (!AppDataSource.isInitialized) {
      throw new AuthError(
        'Banco de dados indisponível. Aguarde a inicialização do backend e tente novamente.',
        503,
        'DATABASE_UNAVAILABLE',
      );
    }

    const plantaRepository = AppDataSource.getRepository(Planta);
    const plantasAtivas = await plantaRepository.find({
      where: { ativo: true },
      select: { id: true, codigo: true, nome: true },
    });

    const unidadesLocais: UnidadeDisponivel[] = [];
    for (const planta of plantasAtivas) {
      const codigo = normalizarCodigoUnidade(planta.codigo);
      if (!codigo || HIDDEN_UNIT_CODES.has(codigo)) continue;
      unidadesLocais.push({
        id: planta.id,
        codigo,
        nome: planta.nome,
      });
    }

    let externalCodes = new Set<string>();
    let externalCatalogUnavailable = false;

    try {
      const authServiceUrl = this.getAuthServiceUrl();
      const response = await axios.get(`${authServiceUrl}/auth/external/units`, {
        timeout: 5000,
      });
      externalCodes = this.extrairCodigosExternos(response.data);
    } catch (error: any) {
      externalCatalogUnavailable = true;
      logger.warn(
        { err: error?.message || error },
        '[AuthService] Catálogo externo de unidades indisponível; mantendo apenas unidade SEST.',
      );
    }

    const unidades = unidadesLocais
      .filter((unidade) => ehUnidadeLegada(unidade.codigo) || externalCodes.has(unidade.codigo))
      .sort((a, b) => {
        if (ehUnidadeLegada(a.codigo) && !ehUnidadeLegada(b.codigo)) return -1;
        if (!ehUnidadeLegada(a.codigo) && ehUnidadeLegada(b.codigo)) return 1;
        return a.nome.localeCompare(b.nome, 'pt-BR');
      });

    return { unidades, externalCatalogUnavailable };
  }

  /**
   * Realiza a chamada HTTP Axios para o serviço de autenticação dass_auth_service
   * (Portal Unix para SEST ou DASS Identidades para demais unidades), sem fallback entre domínios.
   */
  public static async autenticar(
    usuario: string,
    senha: string,
    unidade: string = LEGACY_UNIT_CODE,
  ): Promise<{ data: any; setCookies: string[] }> {
    const authServiceUrl = this.getAuthServiceUrl();
    const unidadeNormalizada = normalizarCodigoUnidade(unidade) || LEGACY_UNIT_CODE;
    const isLegado = ehUnidadeLegada(unidadeNormalizada);
    const endpoint = isLegado
      ? `${authServiceUrl}/auth/login`
      : `${authServiceUrl}/auth/external/login`;
    const payload = isLegado
      ? { usuario, senha }
      : { unidade: unidadeNormalizada, usuario, senha };

    try {
      const response = await axios.post(endpoint, payload, { timeout: 5000 });

      logger.info(
        { unidade: unidadeNormalizada, dominio: isLegado ? 'LEGADO' : 'EXTERNO' },
        '[AuthService] Autenticação concluída pelo serviço oficial.',
      );
      return {
        data: response.data,
        setCookies: this.extrairCookiesSessao(response.headers),
      };
    } catch (error: any) {
      const axiosError = error as AxiosError<any>;
      const status = axiosError.response?.status;
      const responseCode = axiosError.response?.data?.code;
      const responseMessage = axiosError.response?.data?.message;
      const isTimeout = axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout');

      logger.error({
        unidade: unidadeNormalizada,
        status: status || null,
        code: responseCode || axiosError.code || null,
      }, '[AuthService] Falha na comunicação com o serviço de autenticação.');

      if (!isLegado && status === 403 && typeof responseCode === 'string' && EXTERNAL_BLOCKED_CODES.has(responseCode)) {
        throw new AuthError(
          responseMessage || 'Acesso bloqueado no DASS Identidades.',
          403,
          responseCode,
        );
      }

      if (status === 429) {
        throw new AuthError(
          responseMessage || 'Muitas tentativas de login. Tente novamente mais tarde.',
          429,
          typeof responseCode === 'string' ? responseCode : 'AUTHENTICATION_RATE_LIMITED',
        );
      }

      if (status === 401 || status === 403) {
        throw new AuthError(
          isLegado
            ? 'Credenciais inválidas.'
            : (responseMessage || 'Usuário, unidade ou senha incorretos.'),
          401,
          isLegado
            ? 'AUTH_UNAUTHORIZED'
            : (typeof responseCode === 'string' ? responseCode : 'INVALID_CREDENTIALS'),
        );
      }

      if (isTimeout || !axiosError.response) {
        throw new AuthError(
          'Serviço de autenticação temporariamente indisponível.',
          503,
          'AUTH_SERVICE_UNAVAILABLE',
        );
      }

      throw new AuthError(
        'Erro de comunicação com o serviço de autenticação legado.',
        502,
        'AUTH_COMMUNICATION_ERROR',
      );
    }
  }

  /**
   * Compatibilidade legada: autentica via Portal Unix (SEST).
   */
  public static async autenticarLegado(
    usuario: string,
    senha: string,
  ): Promise<{ data: any; setCookies: string[] }> {
    return this.autenticar(usuario, senha, LEGACY_UNIT_CODE);
  }

  public static async renovarSessaoLegada(
    cookieHeader?: string,
  ): Promise<{ token: string; setCookies: string[] }> {
    const cookies = this.filtrarCookieHeader(cookieHeader);
    if (!cookies?.split(';').some((cookie) => cookie.trim().startsWith('refreshToken='))) {
      throw new AuthError('Sessão expirada ou inválida. Entre novamente.', 401, 'AUTH_REFRESH_REJECTED');
    }

    try {
      const response = await axios.post(
        `${this.getAuthServiceUrl()}/auth/me`,
        {},
        { headers: { Cookie: cookies }, timeout: 5000 },
      );
      const token = response.data?.data?.token || response.data?.token;
      if (typeof token !== 'string' || !token) {
        throw new AuthError(
          'O serviço de autenticação não retornou um novo token.',
          502,
          'AUTH_REFRESH_TOKEN_MISSING',
        );
      }

      return { token, setCookies: this.extrairCookiesSessao(response.headers) };
    } catch (error: any) {
      if (error instanceof AuthError) throw error;

      const axiosError = error as AxiosError;
      const status = axiosError.response?.status;
      const setCookies = this.extrairCookiesSessao(axiosError.response?.headers);
      const isTimeout = axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout');

      if (status === 401) {
        throw new AuthError(
          'Sessão expirada ou inválida. Entre novamente.',
          401,
          'AUTH_REFRESH_REJECTED',
          { setCookies },
        );
      }

      if (isTimeout || !axiosError.response) {
        throw new AuthError(
          'Serviço de autenticação temporariamente indisponível.',
          503,
          'AUTH_SERVICE_UNAVAILABLE',
          { setCookies },
        );
      }

      throw new AuthError(
        'Erro de comunicação com o serviço de autenticação.',
        502,
        'AUTH_REFRESH_COMMUNICATION_ERROR',
        { setCookies },
      );
    }
  }

  public static async encerrarSessaoLegada(
    cookieHeader?: string,
  ): Promise<{ status: number; setCookies: string[] }> {
    try {
      const cookie = this.filtrarCookieHeader(cookieHeader);
      const response = await axios.post(
        `${this.getAuthServiceUrl()}/auth/logout`,
        {},
        {
          headers: cookie ? { Cookie: cookie } : undefined,
          timeout: 5000,
          validateStatus: () => true,
        },
      );

      return {
        status: response.status,
        setCookies: this.extrairCookiesSessao(response.headers),
      };
    } catch (error: any) {
      const axiosError = error as AxiosError;
      const isTimeout = axiosError.code === 'ECONNABORTED' || axiosError.message?.includes('timeout');
      throw new AuthError(
        isTimeout || !axiosError.response
          ? 'Serviço de autenticação temporariamente indisponível.'
          : 'Erro de comunicação com o serviço de autenticação.',
        isTimeout || !axiosError.response ? 503 : 502,
        'AUTH_LOGOUT_UNAVAILABLE',
        { setCookies: this.extrairCookiesSessao(axiosError.response?.headers) },
      );
    }
  }

  /**
   * Busca o e-mail do usuário no serviço legado a partir da matrícula.
   */
  public static async buscarEmailLegado(matricula: string): Promise<string | null> {
    try {
      const authServiceUrl = this.getAuthServiceUrl();
      const emailResponse = await axios.get(`${authServiceUrl}/user/email/${matricula}`, {
        timeout: 5000
      });
      return emailResponse.data?.email || null;
    } catch (emailError: any) {
      logger.warn({ matricula, err: emailError.message || emailError }, '[AuthService] Não foi possível buscar o e-mail do usuário no legado:');
      return null;
    }
  }

  /**
   * Processa o login completo por meio do dass_auth_service (Unix ou DASS Identidades),
   * decodifica o JWT, normaliza chaves de crachá/RFID, resolve a planta da unidade e efetua o Upsert no PostgreSQL.
   */
  public static async processarLogin(
    usuario: string,
    senha: string,
    unidade?: string,
  ): Promise<SsoLoginResult> {
    if (!AppDataSource.isInitialized) {
      throw new AuthError(
        'Banco de dados indisponível. Aguarde a inicialização do backend e tente novamente.',
        503,
        'DATABASE_UNAVAILABLE'
      );
    }

    // 1. Autentica no serviço oficial (SEST -> /auth/login; outras unidades -> /auth/external/login)
    const unidadeSolicitada = unidade ? normalizarCodigoUnidade(unidade) : '';
    const { data: legacyResponse, setCookies } = unidadeSolicitada
      ? await this.autenticar(usuario, senha, unidadeSolicitada)
      : await this.autenticarLegado(usuario, senha);

    const usuarioRepository = AppDataSource.getRepository(Usuario);
    const perfilRepository = AppDataSource.getRepository(Perfil);
    const plantaRepository = AppDataSource.getRepository(Planta);

    // ═══ FLUXO COM RESPOSTA DO SERVIÇO DE AUTENTICAÇÃO ═══
    // 2. Extração dinâmica do token suportando diferentes aninhamentos de payload
    const token =
      legacyResponse?.data?.token ||
      legacyResponse?.token ||
      legacyResponse?.data?.accessToken ||
      legacyResponse?.accessToken;

    if (!token) {
      throw new AuthError(
        'Token não retornado pelo serviço de autenticação.',
        401,
        'AUTH_TOKEN_MISSING'
      );
    }

    // 3. Validar a assinatura e decodificar as claims do token JWT.
    let decoded: any;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET || '', { clockTolerance: 120 });
    } catch {
      throw new AuthError(
        'O serviço de autenticação retornou um token inválido.',
        401,
        'AUTH_TOKEN_INVALID'
      );
    }
    const unixNomeRaw = typeof (decoded?.nome || legacyResponse?.data?.nome) === 'string'
      ? String(decoded?.nome || legacyResponse?.data?.nome).trim()
      : '';
    const unixNome = unixNomeRaw || 'Usuário ERP';
    // O SSO pode variar a capitalização do identificador. A identidade local
    // do ERP é canônica e case-insensitive para impedir usuários duplicados.
    const unixUsuario = String(
      decoded?.usuario || legacyResponse?.data?.usuario || usuario
    ).trim().toLowerCase();
    const unixFuncaoRaw = typeof decoded?.funcao === 'string' ? decoded.funcao.trim() : '';
    const unixFuncao = unixFuncaoRaw || 'Operador';
    const authOrigin = String(decoded?.origem || decoded?.authOrigin || 'LEGADO').trim().toUpperCase();
    const unidadeToken = normalizarCodigoUnidade(decoded?.unidade);
    const unidadeEfetiva = unidadeSolicitada || unidadeToken;

    // 4. Extração agnóstica das chaves duplas de crachá (RFID e Código de Barras)
    const rawRfid =
      decoded?.rfid ||
      decoded?.chip_rfid ||
      decoded?.rfid_chip ||
      legacyResponse?.data?.rfid ||
      legacyResponse?.rfid ||
      null;

    const rawBarcode =
      decoded?.codbarras ||
      decoded?.codigo_barras ||
      decoded?.codigoBarrasCracha ||
      decoded?.codigo_barras_cracha ||
      decoded?.codigoCracha ||
      decoded?.codigoCrachao ||
      decoded?.cracha ||
      decoded?.codigo_cracha ||
      decoded?.codigo_crachao ||
      legacyResponse?.data?.codbarras ||
      legacyResponse?.data?.codigo_barras ||
      legacyResponse?.data?.codigoBarrasCracha ||
      legacyResponse?.data?.codigo_barras_cracha ||
      legacyResponse?.data?.codigoCracha ||
      legacyResponse?.data?.codigoCrachao ||
      legacyResponse?.data?.cracha ||
      legacyResponse?.codbarras ||
      legacyResponse?.codigo_barras ||
      legacyResponse?.codigoBarrasCracha ||
      legacyResponse?.codigoCracha ||
      legacyResponse?.codigoCrachao ||
      legacyResponse?.cracha ||
      null;

    const unixRfid = rawRfid ? Usuario.normalizarCodigoCrachao(String(rawRfid)) || null : null;
    const unixBarcode = rawBarcode ? Usuario.normalizarCodigoCrachao(String(rawBarcode)) || null : null;

    // 5. Busca e-mail complementar no legado apenas para contas Unix com matrícula
    let unixEmail: string | null = typeof decoded?.email === 'string' && decoded.email.trim()
      ? decoded.email.trim()
      : null;
    if (!unixEmail && decoded?.matricula && authOrigin !== 'EXTERNO') {
      unixEmail = await this.buscarEmailLegado(decoded.matricula);
    }

    // 6. Upsert no banco de dados local (PostgreSQL)
    let userLocal = await usuarioRepository
      .createQueryBuilder('usuario')
      .leftJoinAndSelect('usuario.perfil', 'perfil')
      .leftJoinAndSelect('usuario.planta', 'planta')
      .where('LOWER(usuario.usuario) = :usuario', { usuario: unixUsuario })
      .orderBy('usuario.created_at', 'ASC')
      .getOne();

    if (userLocal && !userLocal.ativo) {
      throw new AuthError('Usuário inativo.', 403, 'AUTH_USER_INACTIVE');
    }

    const resolverPlantaPorUnidade = async (): Promise<Planta | null> => {
      if (unidadeEfetiva) {
        const plantaPorCodigo = await plantaRepository.findOne({
          where: { codigo: unidadeEfetiva, ativo: true },
        });
        if (plantaPorCodigo) return plantaPorCodigo;

        if (unidadeSolicitada && !ehUnidadeLegada(unidadeSolicitada)) {
          throw new AuthError(
            'Unidade inexistente ou inativa no ERP.',
            403,
            'PLANTA_INATIVA_OU_INEXISTENTE',
          );
        }
      }

      return plantaRepository.findOne({ where: { ativo: true } });
    };

    let plantaSessao: Planta | null = null;

    if (userLocal) {
      const ehMultiPlanta = isMultiPlantaAdmin({
        perfilNome: userLocal.perfil?.nome,
      });

      if (unidadeSolicitada && unidadeToken && unidadeSolicitada !== unidadeToken && !ehMultiPlanta) {
        throw new AuthError(
          'Acesso negado para a unidade selecionada.',
          403,
          'FORBIDDEN_PLANT_SCOPE',
        );
      }

      if (ehMultiPlanta) {
        if (unidadeEfetiva) {
          plantaSessao = await resolverPlantaPorUnidade();
        } else if (userLocal.planta) {
          plantaSessao = userLocal.planta;
        }
      } else if (userLocal.plantaId) {
        plantaSessao = userLocal.planta
          || (await plantaRepository.findOne({ where: { id: userLocal.plantaId } }))
          || null;
      } else if (unidadeEfetiva) {
        plantaSessao = await resolverPlantaPorUnidade();
        if (plantaSessao) {
          userLocal.planta = plantaSessao;
          userLocal.plantaId = plantaSessao.id;
        }
      }

      if (unixNomeRaw) userLocal.nomeCompleto = unixNomeRaw;
      if (unixEmail) userLocal.email = unixEmail;
      if (unixFuncaoRaw) userLocal.cargo = unixFuncaoRaw;
      if (unixRfid) userLocal.rfid = unixRfid;
      if (unixBarcode) {
        userLocal.codigoBarrasCracha = unixBarcode;
        userLocal.codigoCrachao = unixBarcode;
        userLocal.codigoCracha = unixBarcode;
      }
      userLocal.ultimoAcesso = new Date();
      userLocal = await usuarioRepository.save(userLocal);

      userLocal =
        (await usuarioRepository.findOne({
          where: { id: userLocal.id },
          relations: { perfil: true, planta: true }
        })) || userLocal;
    } else {
      const nomePerfilInicial = USUARIOS_ADMIN_AUTOMACAO.has(unixUsuario)
        ? PERFIL_ADMIN_AUTOMACAO
        : 'VISUALIZADOR';
      const perfil = await perfilRepository.findOne({ where: { nome: nomePerfilInicial, ativo: true } });
      if (!perfil) {
        throw new AuthError(
          nomePerfilInicial === PERFIL_ADMIN_AUTOMACAO
            ? 'Perfil da equipe de automação não foi provisionado.'
            : 'Perfil VISUALIZADOR não foi provisionado.',
          500,
          'AUTH_RBAC_PROFILE_MISSING',
        );
      }

      const ehMultiPlantaNovo = isMultiPlantaAdmin({
        perfilNome: perfil.nome,
      });
      if (unidadeSolicitada && unidadeToken && unidadeSolicitada !== unidadeToken && !ehMultiPlantaNovo) {
        throw new AuthError(
          'Acesso negado para a unidade selecionada.',
          403,
          'FORBIDDEN_PLANT_SCOPE',
        );
      }

      let planta = await resolverPlantaPorUnidade();
      if (!planta) {
        planta = plantaRepository.create({
          codigo: LEGACY_UNIT_CODE,
          nome: 'Planta Padrão',
          endereco: 'Endereço Padrão',
          cidade: 'Cidade Padrão',
          estado: 'EX',
          ativo: true
        });
        planta = await plantaRepository.save(planta);
        await garantirSetoresOperacionaisPlantas(AppDataSource.manager, planta.id);
      }
      plantaSessao = planta;

      userLocal = usuarioRepository.create({
        usuario: unixUsuario,
        nomeCompleto: unixNome,
        email: unixEmail,
        cargo: unixFuncao,
        rfid: unixRfid,
        codigoBarrasCracha: unixBarcode,
        codigoCrachao: unixBarcode || unixRfid,
        codigoCracha: unixBarcode || unixRfid,
        senhaHash: 'EXTERNAL_AUTH_ONLY',
        perfil,
        planta,
        plantaId: planta.id,
        ativo: true,
        ultimoAcesso: new Date()
      });

      userLocal = await usuarioRepository.save(userLocal);
    }

    if (!userLocal.perfil || !userLocal.perfil.ativo) {
      throw new AuthError('O perfil de acesso deste usuário está inativo.', 403, 'AUTH_PROFILE_INACTIVE');
    }

    const plantaIdEfetiva = isMultiPlantaAdmin({ perfilNome: userLocal.perfil?.nome })
      ? (plantaSessao?.id || userLocal.plantaId)
      : (userLocal.plantaId || plantaSessao?.id || '');

    const permissoes = await obterPermissoesGlobais(userLocal.perfilId);
    const acessoMultiPlanta = ehPerfilAdminAutomacao(userLocal.perfil?.nome);
    const podeInterromperSla = await usuarioPodeInterromperSla(
      userLocal.id,
      userLocal.usuario,
      userLocal.perfil?.nome,
    );

    return {
      token,
      setCookies,
      usuario: {
        id: userLocal.id,
        nomeCompleto: userLocal.nomeCompleto,
        usuario: userLocal.usuario,
        cargo: userLocal.cargo,
        email: userLocal.email,
        ativo: userLocal.ativo,
        perfilId: userLocal.perfilId,
        perfilNome: userLocal.perfil?.nome || null,
        permissoes,
        podeInterromperSla,
        acessoMultiPlanta,
        setorId: userLocal.setorId,
        plantaId: plantaIdEfetiva,
        plantaCodigo: plantaSessao?.codigo || userLocal.planta?.codigo || unidadeEfetiva || null,
        plantaNome: plantaSessao?.nome || userLocal.planta?.nome || null,
        gestorId: userLocal.gestorId,
        ultimoAcesso: userLocal.ultimoAcesso?.toISOString(),
        createdAt: userLocal.createdAt.toISOString(),
        updatedAt: userLocal.updatedAt.toISOString()
      }
    };
  }

  /**
   * Valida credenciais de crachá/RFID de forma agnóstica a hardware, restrita à planta da sessão.
   */
  public static async validarCracha(codigoCredencial: string, plantaId: string) {
    const plantaEscopo = typeof plantaId === 'string' ? plantaId.trim() : '';
    if (!plantaEscopo) {
      throw new PlantaScopeError('Usuário sem planta de lotação associada.', 403, FORBIDDEN_PLANT_SCOPE_CODE);
    }

    const codigoLimpo = Usuario.normalizarCodigoCrachao(codigoCredencial);
    if (!codigoLimpo) {
      throw new AuthError('Código de credencial inválido ou vazio.', 400, 'INVALID_CREDENTIAL_FORMAT');
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(codigoLimpo);
    const usuarioRepo = AppDataSource.getRepository(Usuario);

    const query = usuarioRepo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.perfil', 'perfil')
      .leftJoinAndSelect('u.setor', 'setor')
      .where('u.ativo = true')
      .andWhere('u.plantaId = :plantaId', { plantaId: plantaEscopo });

    if (isUuid) {
      query.andWhere('u.id = :uuid', { uuid: codigoLimpo });
    } else {
      query.andWhere(
        '(UPPER(u.rfid) = :code OR UPPER(u.codigo_barras_cracha) = :code OR UPPER(u.codigo_crachao) = :code OR UPPER(u.codigo_cracha) = :code OR UPPER(u.usuario) = :code OR UPPER(u.email) = :code)',
        { code: codigoLimpo }
      );
    }

    const user = await query.getOne();

    if (!user) {
      throw new AuthError('Credencial de gestor/coordenador inválida ou crachá não cadastrado.', 404, 'CREDENCIAL_INVALIDA');
    }

    if (!user.ativo) {
      throw new AuthError('Usuário associado a este crachá está inativo.', 403, 'USUARIO_INATIVO');
    }

    return {
      message: 'Credencial de gestor/coordenador validada com sucesso.',
      usuario: {
        id: user.id,
        nomeCompleto: user.nomeCompleto,
        cargo: user.cargo,
        perfilId: user.perfilId,
        perfilNome: user.perfil?.nome || null,
        setorId: user.setorId
      }
    };
  }
}
