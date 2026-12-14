import { In } from 'typeorm';
import { AppDataSource } from '../config/database';
import { logger } from '../config/logger';
import { Planta } from '../entities/Planta';
import { Marca } from '../entities/Marca';
import { Setor } from '../entities/Setor';
import { ConfigCategoria } from '../entities/ConfigCategoria';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { EstacaoTrabalho } from '../entities/EstacaoTrabalho';
import { Perfil } from '../entities/Perfil';
import { Usuario } from '../entities/Usuario';
import { Modelo, ModeloStatus } from '../entities/Modelo';
import { Peca } from '../entities/Peca';
import { CatalogoPeca } from '../entities/CatalogoPeca';
import { RotaModelo, TipoExecucao } from '../entities/RotaModelo';
import { OrdemTeste, OrdemTesteStatus } from '../entities/OrdemTeste';
import { Rastreamento, RastreamentoStatus, TipoLote } from '../entities/Rastreamento';
import { OcorrenciaProducao, TipoOcorrencia, GravidadeOcorrencia, StatusOcorrencia } from '../entities/OcorrenciaProducao';
import { Inspecao, TipoInspecao, ResultadoInspecao } from '../entities/Inspecao';
import { Divergencia } from '../entities/Divergencia';
import { Retrabalho } from '../entities/Retrabalho';
import { CatalogoItemChecklist } from '../entities/CatalogoItemChecklist';
import { ChecklistTemplate } from '../entities/ChecklistTemplate';
import { ChecklistTemplateItem } from '../entities/ChecklistTemplateItem';
import { DEFAULT_SLA_PADRAO_MIN } from '../services/setor.service';
import { garantirTicketsSetorDaOrdem } from '../services/ticket-setor.service';

const PLANTA_DEMO_CODIGO = 'SEST';
const DURACAO_RASTREAMENTO_DEMO_MIN = 60;
const CODIGOS_ORDENS_DEMO = {
  airMax: 'OT-20261001-001',
  pegasus: 'OT-20261002-002',
  disruptor: 'OT-20261003-003',
  riva: 'OT-20261004-004',
  soho: 'OT-20261005-005',
  kr6: 'OT-20261006-006',
};
const ETAPAS_ROTA_DEMO = [
  { tipo: 'ALMOXARIFADO_MODELAGEM', ordem: 1, apenasSaida: false },
  { tipo: 'NAVALHA', ordem: 2, apenasSaida: false },
  { tipo: 'CORTE_DUBLAGEM', ordem: 3, apenasSaida: false },
  { tipo: 'CORTE_PONTE', ordem: 4, apenasSaida: false },
  { tipo: 'CORTE_LECTRA', ordem: 5, apenasSaida: false },
  { tipo: 'CORTE_ATOM', ordem: 6, apenasSaida: false },
  { tipo: 'CORTE_LASER', ordem: 7, apenasSaida: false },
  { tipo: 'TELAS', ordem: 8, apenasSaida: false },
  { tipo: 'SERIGRAFIA', ordem: 9, apenasSaida: false },
  { tipo: 'APOIO', ordem: 10, apenasSaida: false },
  { tipo: 'COSTURA', ordem: 11, apenasSaida: false },
  { tipo: 'MONTAGEM', ordem: 12, apenasSaida: false },
  { tipo: 'LABORATORIO', ordem: 13, apenasSaida: false },
];

export function assertDemoSeedAllowed(
  env: Partial<Pick<NodeJS.ProcessEnv, 'NODE_ENV' | 'ERP_ALLOW_DEMO_SEED'>> = process.env,
): void {
  if (env.NODE_ENV?.trim().toLowerCase() !== 'development') {
    throw new Error('O seed demonstrativo só pode ser executado com NODE_ENV=development.');
  }
  if (env.ERP_ALLOW_DEMO_SEED !== 'true') {
    throw new Error('Defina ERP_ALLOW_DEMO_SEED=true para executar o seed demonstrativo.');
  }
}

export function assertNoExistingDemoOrders(existingCodes: readonly string[]): void {
  if (existingCodes.length > 0) {
    throw new Error(
      `Seed demonstrativo cancelado: já existem ordens com códigos reservados (${existingCodes.join(', ')}); a origem demo não pode ser comprovada.`,
    );
  }
}

async function runSeed() {
  logger.info('Iniciando seed demonstrativo.');

  await AppDataSource.initialize();

  try {
    const plantaRepo = AppDataSource.getRepository(Planta);
    const plantaDemo = await plantaRepo.findOne({ where: { codigo: PLANTA_DEMO_CODIGO } });
    if (!plantaDemo) {
      throw new Error(
        `Planta oficial ${PLANTA_DEMO_CODIGO} não encontrada. Execute as migrations e db:bootstrap antes do seed demonstrativo.`,
      );
    }

    const ordemRepo = AppDataSource.getRepository(OrdemTeste);
    const ordensExistentes = await ordemRepo.find({
      where: { codigoBarras: In(Object.values(CODIGOS_ORDENS_DEMO)) },
      select: { codigoBarras: true },
    });
    assertNoExistingDemoOrders(ordensExistentes.map((ordem) => ordem.codigoBarras));

    const categoriaRepo = AppDataSource.getRepository(ConfigCategoria);
    const opcaoRepo = AppDataSource.getRepository(ConfigOpcao);
    const catSetorTipo = await categoriaRepo.findOne({ where: { slug: 'setor_tipo' } });
    const catSubsetorCorte = await categoriaRepo.findOne({ where: { slug: 'subsetor_corte' } });
    if (!catSetorTipo || !catSubsetorCorte) {
      throw new Error('Categorias oficiais de setores não encontradas após o bootstrap.');
    }

    const [opcoesSetorTipo, opcoesSubsetorCorte] = await Promise.all([
      opcaoRepo.find({ where: { plantaId: plantaDemo.id, categoriaId: catSetorTipo.id, ativo: true } }),
      opcaoRepo.find({ where: { plantaId: plantaDemo.id, categoriaId: catSubsetorCorte.id, ativo: true } }),
    ]);
    const opcoesSetorTipoMap = new Map(opcoesSetorTipo.map((opcao) => [opcao.valor.toUpperCase(), opcao]));
    const opcoesCorteMap = new Map(
      opcoesSubsetorCorte.map((opcao) => [opcao.valor.trim().toLowerCase(), opcao]),
    );

    const setorRepo = AppDataSource.getRepository(Setor);
    const setoresPadraoMap = new Map<string, Setor>();
    const tipoPorOpcaoId = new Map(opcoesSetorTipo.map((opcao) => [opcao.id, opcao.valor.toUpperCase()]));
    for (const setor of await setorRepo.find({ where: { plantaId: plantaDemo.id, ativo: true } })) {
      const tipo = tipoPorOpcaoId.get(setor.tipoOpcaoId);
      if (tipo) {
        setoresPadraoMap.set(tipo, setor);
      }
    }
    logger.info({ planta: plantaDemo.codigo }, '[Demo] Usando setores e opções oficiais da planta SEST.');

    // ------------------------------------------------------------------
    // PASSO 1/8: Marcas demonstrativas
    // ------------------------------------------------------------------
    logger.info('[DEMO 1/8] Marcas');
    const marcaRepo = AppDataSource.getRepository(Marca);
    const marcasNomes = ['Nike', 'Fila', 'Osklen', 'Olympikus', 'Mizuno', 'Adidas'];
    const marcasMap = new Map<string, Marca>();

    for (const nome of marcasNomes) {
      let marca = await marcaRepo.findOne({ where: { plantaId: plantaDemo.id, nome } });
      if (!marca) {
        marca = await marcaRepo.save(
          marcaRepo.create({ planta: plantaDemo, plantaId: plantaDemo.id, nome, ativo: true }),
        );
        logger.info({ marca: nome }, `Marca '${nome}' criada`);
      }
      marcasMap.set(nome, marca);
    }

    // ------------------------------------------------------------------
    // PASSO 2/8: Estações de Trabalho demonstrativas
    // ------------------------------------------------------------------
    logger.info('[DEMO 2/8] Estações de Trabalho');
    const estacaoRepo = AppDataSource.getRepository(EstacaoTrabalho);
    const estacoesData = [
      { codigo: 'LEC-01', tipo: 'CORTE_LECTRA', desc: 'Lectra Vector Fashion iX', equipamento: 'Mesa de Corte Automático' },
      { codigo: 'PON-01', tipo: 'CORTE_PONTE', desc: 'Prensa Ponte S530 Atom', equipamento: 'Prensa Balancim Ponte' },
      { codigo: 'ATM-01', tipo: 'CORTE_ATOM', desc: 'Atom FlashCut 888', equipamento: 'Mesa Faca Oscilante' },
      { codigo: 'LAS-01', tipo: 'CORTE_LASER', desc: 'Laser Sei Mercury 600', equipamento: 'Corte a Laser CO2' },
      { codigo: 'SER-01', tipo: 'SERIGRAFIA', desc: 'Carrossel M&R Diamondback', equipamento: 'Carrossel Serigráfico Automático' },
      { codigo: 'APO-01', tipo: 'APOIO', desc: 'Prensa Térmica Transfer 40x50', equipamento: 'Prensa Térmica Pneumática' },
      { codigo: 'COS-01', tipo: 'COSTURA', desc: 'Brother S-7300A Transporte Triplo', equipamento: 'Máquina Reta Transporte Triplo' },
      { codigo: 'COS-02', tipo: 'COSTURA', desc: 'Pfaff 1295 Pesponto Duplo', equipamento: 'Pesponto Duplo Eletrônica' },
      { codigo: 'MON-01', tipo: 'MONTAGEM', desc: 'Conformadeira de Bico Iron Fox', equipamento: 'Conformadeira Hidráulica' },
      { codigo: 'MON-02', tipo: 'MONTAGEM', desc: 'Estufa Reativadora Flash', equipamento: 'Estufa Infravermelho' },
      { codigo: 'LAB-01', tipo: 'LABORATORIO', desc: 'Dinamômetro Tensil Kratos 500kg', equipamento: 'Ensaio de Tração/Adesão' },
    ];

    const estacoesMap = new Map<string, EstacaoTrabalho>();
    for (const est of estacoesData) {
      const setor = setoresPadraoMap.get(est.tipo);
      if (!setor) continue;

      let estacao = await estacaoRepo.findOne({
        where: { plantaId: plantaDemo.id, codigo: est.codigo },
      });
      if (!estacao) {
        estacao = await estacaoRepo.save(
          estacaoRepo.create({
            planta: plantaDemo,
            plantaId: plantaDemo.id,
            setor,
            codigo: est.codigo,
            descricao: est.desc,
            tipoEquipamento: est.equipamento,
            ativo: true,
          }),
        );
      }
      estacoesMap.set(est.codigo, estacao);
    }
    logger.info({ estacoes: estacoesMap.size }, `[Demo] ${estacoesMap.size} estações criadas ou reutilizadas.`);

    // ------------------------------------------------------------------
    // PASSO 3/8: Usuários demonstrativos e crachás
    // ------------------------------------------------------------------
    logger.info('[DEMO 3/8] Usuários e crachás');
    const perfilRepo = AppDataSource.getRepository(Perfil);
    const usuarioRepo = AppDataSource.getRepository(Usuario);

    const perfilAdmin = await perfilRepo.findOne({ where: { nome: 'ADMIN_AUTOMACAO' } });
    const perfilVisualizador = await perfilRepo.findOne({ where: { nome: 'VISUALIZADOR' } });
    const perfilEfetivo = perfilAdmin || perfilVisualizador;
    if (!perfilEfetivo) {
      throw new Error('Perfil demonstrativo não encontrado após migrations e bootstrap.');
    }

    const usuariosData = [
      {
        usuario: 'carlos.corte',
        nomeCompleto: 'Carlos Eduardo Oliveira',
        cargo: 'Operador de Corte',
        tipoSetor: 'CORTE_LECTRA',
        cracha: '4819289288001',
        rfid: '2629318001',
        podeInterromperSla: false,
      },
      {
        usuario: 'mariana.costura',
        nomeCompleto: 'Mariana Souza Santos',
        cargo: 'Costureira Especialista',
        tipoSetor: 'COSTURA',
        cracha: '4819289288002',
        rfid: '2629318002',
        podeInterromperSla: false,
      },
      {
        usuario: 'roberto.montagem',
        nomeCompleto: 'Roberto Alves Ribeiro',
        cargo: 'Montador Técnico de Protótipos',
        tipoSetor: 'MONTAGEM',
        cracha: '4819289288003',
        rfid: '2629318003',
        podeInterromperSla: false,
      },
      {
        usuario: 'patricia.qualidade',
        nomeCompleto: 'Patrícia Lima Mendes',
        cargo: 'Inspetora de Qualidade',
        tipoSetor: 'LABORATORIO',
        cracha: '4819289288004',
        rfid: '2629318004',
        podeInterromperSla: true,
      },
      {
        usuario: 'lucas.pcp',
        nomeCompleto: 'Lucas Fernandes Ramos',
        cargo: 'Analista de Planejamento e Controle (PCP)',
        tipoSetor: 'ALMOXARIFADO_MODELAGEM',
        cracha: '4819289288005',
        rfid: '2629318005',
        podeInterromperSla: true,
      },
    ];

    const usuariosMap = new Map<string, Usuario>();
    const adminUser = await usuarioRepo.findOne({ where: { usuario: 'jose.falcao' } });
    if (adminUser?.plantaId === plantaDemo.id) usuariosMap.set('jose.falcao', adminUser);

    for (const u of usuariosData) {
      let user = await usuarioRepo.findOne({ where: { usuario: u.usuario } });
      if (user && user.plantaId !== plantaDemo.id) {
        throw new Error(
          `O usuário demonstrativo ${u.usuario} já pertence a outra planta; resolva o vínculo antes de executar o seed.`,
        );
      }
      const setor = setoresPadraoMap.get(u.tipoSetor);
      if (!user) {
        user = await usuarioRepo.save(
          usuarioRepo.create({
            usuario: u.usuario,
            nomeCompleto: u.nomeCompleto,
            cargo: u.cargo,
            email: `${u.usuario}@calcadosdass.com.br`,
            setor: setor || undefined,
            planta: plantaDemo,
            plantaId: plantaDemo.id,
            perfil: perfilEfetivo,
            codigoCracha: u.cracha,
            codigoCrachao: u.cracha,
            codigoBarrasCracha: u.cracha,
            rfid: u.rfid,
            podeInterromperSla: u.podeInterromperSla,
            senhaHash: 'EXTERNAL_AUTH_ONLY',
            ativo: true,
            ultimoAcesso: new Date(),
          }),
        );
      }
      usuariosMap.set(u.usuario, user);
    }
    logger.info('[OK] Usuários operacionais e crachás cadastrados com sucesso.');

    // ------------------------------------------------------------------
    // PASSO 4/8: Itens de checklist demonstrativos e template de inspeção
    // ------------------------------------------------------------------
    logger.info('[DEMO 4/8] Checklists');
    const checklistCatRepo = AppDataSource.getRepository(CatalogoItemChecklist);
    const templateRepo = AppDataSource.getRepository(ChecklistTemplate);
    const templateItemRepo = AppDataSource.getRepository(ChecklistTemplateItem);

    const checklistItensSetor = [
      { tipo: 'CORTE_LECTRA', desc: 'Inspeção do sentido do fio e ausência de desvio angular no corte' },
      { tipo: 'CORTE_PONTE', desc: 'Verificação do corte de biqueiras e contrafortes (sem rebarbas)' },
      { tipo: 'CORTE_DUBLAGEM', desc: 'Aderência perfeita da dublagem sem formação de bolhas' },
      { tipo: 'SERIGRAFIA', desc: 'Registro de cor e definição dos traços de serigrafia sem borrões' },
      { tipo: 'APOIO', desc: 'Temperatura calibrada e aderência de transfers térmicos' },
      { tipo: 'COSTURA', desc: 'Tensão balanceada dos fios, simetria nas laterais e ausência de pontos soltos' },
      { tipo: 'MONTAGEM', desc: 'Centralização perfeita do cabedal na forma e alinhamento do bico' },
      { tipo: 'MONTAGEM', desc: 'Adesão estrutural solado-cabedal sem resíduos aparentes de adesivo' },
      { tipo: 'LABORATORIO', desc: 'Ensaio de descolagem / tração conforme norma técnica' },
    ];

    let itemIndex = 1;
    for (const item of checklistItensSetor) {
      const opcao = opcoesSetorTipoMap.get(item.tipo);
      if (!opcao) continue;

      const itemCat = await checklistCatRepo.findOne({
        where: { plantaId: plantaDemo.id, setorTipoOpcaoId: opcao.id, descricao: item.desc },
      });
      if (!itemCat) {
        await checklistCatRepo.save(
          checklistCatRepo.create({
            plantaId: plantaDemo.id,
            setorTipoOpcaoId: opcao.id,
            numeroItem: itemIndex++,
            descricao: item.desc,
            tipoResposta: 'OK_NA_PENDENTE',
            obrigatorio: true,
            ordem: itemIndex,
            ativo: true,
          }),
        );
      }
    }

    // Template para Marca Nike no setor de Montagem
    const marcaNike = marcasMap.get('Nike');
    const opcaoMontagem = opcoesSetorTipoMap.get('MONTAGEM');
    if (marcaNike && opcaoMontagem) {
      let templateNike = await templateRepo.findOne({
        where: {
          plantaId: plantaDemo.id,
          marcaId: marcaNike.id,
          setorTipoOpcaoId: opcaoMontagem.id,
        },
      });
      if (!templateNike) {
        templateNike = await templateRepo.save(
          templateRepo.create({
            plantaId: plantaDemo.id,
            marca: marcaNike,
            setorTipoOpcaoId: opcaoMontagem.id,
            nome: 'Checklist Padrão Montagem - Nike',
            descricao: 'Critérios mandatórios de liberação da montagem para calçados esportivos Nike.',
            versao: 1,
            ativo: true,
          }),
        );

        await templateItemRepo.save([
          templateItemRepo.create({
            template: templateNike,
            descricao: 'Conformação de bico uniforme entre pé direito e esquerdo',
            tipoResposta: 'OK_NA_PENDENTE',
            obrigatorio: true,
            ordem: 1,
          }),
          templateItemRepo.create({
            template: templateNike,
            descricao: 'Colagem de sola 100% selada em toda a extensão do vira',
            tipoResposta: 'OK_NA_PENDENTE',
            obrigatorio: true,
            ordem: 2,
          }),
        ]);
      }
    }
    logger.info('[OK] Itens de checklist e templates de inspeção configurados.');

    // ------------------------------------------------------------------
    // PASSO 5/8: Modelos demonstrativos
    // ------------------------------------------------------------------
    logger.info('[DEMO 5/8] Modelos');
    const modeloRepo = AppDataSource.getRepository(Modelo);

    const modelosData = [
      {
        nome: 'Air Max 90 Essential',
        codigoProduto: '3080910',
        marcaNome: 'Nike',
        temporada: '2026/1',
        status: ModeloStatus.EM_TESTE,
      },
      {
        nome: 'Pegasus 40 Road',
        codigoProduto: '3080920',
        marcaNome: 'Nike',
        temporada: '2026/1',
        status: ModeloStatus.LIBERADO,
      },
      {
        nome: 'Disruptor II Heritage',
        codigoProduto: '3060908',
        marcaNome: 'Fila',
        temporada: '2026/2',
        status: ModeloStatus.EM_TESTE,
      },
      {
        nome: 'KR6 Speed Pro',
        codigoProduto: '3060918',
        marcaNome: 'Fila',
        temporada: '2026/2',
        status: ModeloStatus.CADASTRADO,
      },
      {
        nome: 'Riva Couro Nobre',
        codigoProduto: '3060400',
        marcaNome: 'Osklen',
        temporada: '2026/1',
        status: ModeloStatus.EM_TESTE,
      },
      {
        nome: 'Soho Soft Leather',
        codigoProduto: '3060410',
        marcaNome: 'Osklen',
        temporada: '2026/2',
        status: ModeloStatus.EM_TESTE,
      },
      {
        nome: 'Wave Rider Pro 27',
        codigoProduto: '3060420',
        marcaNome: 'Mizuno',
        temporada: '2026/2',
        status: ModeloStatus.CADASTRADO,
      },
      {
        nome: 'Corre Vento 3',
        codigoProduto: '3060430',
        marcaNome: 'Olympikus',
        temporada: '2026/2',
        status: ModeloStatus.CADASTRADO,
      },
    ];

    const modelosMap = new Map<string, Modelo>();
    for (const m of modelosData) {
      const marca = marcasMap.get(m.marcaNome);
      if (!marca) continue;

      let mod = await modeloRepo.findOne({
        where: { plantaId: plantaDemo.id, codigoProduto: m.codigoProduto },
      });
      if (!mod) {
        mod = await modeloRepo.save(
          modeloRepo.create({
            plantaId: plantaDemo.id,
            nome: m.nome,
            codigoProduto: m.codigoProduto,
            marca,
            temporada: m.temporada,
            dataCorte: new Date(),
            status: m.status,
            ativo: true,
          }),
        );
        logger.info({ modelo: m.nome, codigoProduto: m.codigoProduto }, `Modelo '${m.nome}' (${m.codigoProduto}) inserido`);
      } else {
        logger.info(
          { modelo: m.nome, codigoProduto: m.codigoProduto },
          `Modelo existente '${m.codigoProduto}' reutilizado sem alterar dados operacionais.`,
        );
      }
      modelosMap.set(m.codigoProduto, mod);
    }

    // ------------------------------------------------------------------
    // PASSO 6/8: Peças e rotas demonstrativas
    // ------------------------------------------------------------------
    logger.info('[DEMO 6/8] Peças e rotas');
    const pecaRepo = AppDataSource.getRepository(Peca);
    const rotaRepo = AppDataSource.getRepository(RotaModelo);
    const catalogoRepo = AppDataSource.getRepository(CatalogoPeca);

    const catalogoSample = await catalogoRepo.find({ take: 30, order: { numero: 'ASC' } });
    const opcLectra = opcoesCorteMap.get('lectra')!;
    const opcPonte = opcoesCorteMap.get('ponte')!;
    const opcAtom = opcoesCorteMap.get('atom')!;
    const opcLaser = opcoesCorteMap.get('laser')!;

    // Definição das peças por modelo (sempre garantindo ao menos 1 Lectra e 1 Ponte)
    const pecasConfigPorModelo = [
      { nome: 'Gáspea Principal', corte: opcLectra, catOffset: 5 },
      { nome: 'Lingueta Frontal', corte: opcLectra, catOffset: 14 },
      { nome: 'Traseiro Reforçado', corte: opcLectra, catOffset: 23 },
      { nome: 'Biqueira Termoformada', corte: opcPonte, catOffset: 0 },
      { nome: 'Contraforte Calcanhar', corte: opcPonte, catOffset: 1 },
      { nome: 'Palmilha Estrutural', corte: opcPonte, catOffset: 2 },
      { nome: 'Forro Interno Respirável', corte: opcAtom, catOffset: 6 },
      { nome: 'Aplique Laser Lateral', corte: opcLaser, catOffset: 7 },
    ];

    for (const [codigo, modelo] of modelosMap.entries()) {
      const pecasExistentes = await pecaRepo.count({
        where: { plantaId: plantaDemo.id, modeloId: modelo.id },
      });
      if (pecasExistentes === 0) {
        const pecasNovas: Peca[] = [];
        for (let i = 0; i < pecasConfigPorModelo.length; i++) {
          const cfg = pecasConfigPorModelo[i];
          const itemCat = catalogoSample[cfg.catOffset % catalogoSample.length];

          pecasNovas.push(
            pecaRepo.create({
              plantaId: plantaDemo.id,
              modeloId: modelo.id,
              catalogoPecaId: itemCat ? itemCat.id : null,
              nome: `${cfg.nome} - ${modelo.nome}`,
              setorCorteOpcaoId: cfg.corte.id,
              descricao: `Peça de prototipagem para ${modelo.nome}`,
              codigoBarras: `PEC-${codigo}-${i + 1}`,
            }),
          );
        }
        await pecaRepo.save(pecasNovas);
      }

      // Rota demonstrativa associada à unidade oficial SEST.
      const rotasExistentes = await rotaRepo.count({
        where: { modeloId: modelo.id, plantaId: plantaDemo.id },
      });
      if (rotasExistentes === 0) {
        const rotasSalvas: RotaModelo[] = [];
        for (const etapa of ETAPAS_ROTA_DEMO) {
          const setor = setoresPadraoMap.get(etapa.tipo);
          if (!setor) continue;

          rotasSalvas.push(
            rotaRepo.create({
              modeloId: modelo.id,
              plantaId: plantaDemo.id,
              setorId: setor.id,
              ordem: etapa.ordem,
              slaAlvoMin: setor.slaPadraoMin ?? DEFAULT_SLA_PADRAO_MIN,
              versao: 1,
              obrigatorio: true,
              tipoExecucao: TipoExecucao.SEQUENCIAL,
              bipagemApenasSaida: etapa.apenasSaida,
            }),
          );
        }
        await rotaRepo.save(rotasSalvas);
      }
    }
    logger.info('[Demo] Peças e rotas demonstrativas criadas.');

    // ------------------------------------------------------------------
    // PASSO 7/8: Ordens de teste e rastreamentos demonstrativos
    // ------------------------------------------------------------------
    logger.info('[DEMO 7/8] Ordens, tickets e rastreamentos');
    const rastreamentoRepo = AppDataSource.getRepository(Rastreamento);

    const operadorCorte = usuariosMap.get('carlos.corte') || adminUser!;
    const operadorCostura = usuariosMap.get('mariana.costura') || adminUser!;
    const operadorMontagem = usuariosMap.get('roberto.montagem') || adminUser!;
    const inspetoraQualidade = usuariosMap.get('patricia.qualidade') || adminUser!;
    const criadorPcp = usuariosMap.get('lucas.pcp') || adminUser!;

    const ordensConfig = [
      {
        modeloCodigo: '3080910', // Air Max 90 Essential
        codigoBarras: CODIGOS_ORDENS_DEMO.airMax,
        prioridade: 'ALTA',
        status: OrdemTesteStatus.MONTAGEM,
        possuiCaixaTeste: true,
        diasAtras: 3,
        setorAtualTipo: 'MONTAGEM',
        setoresCompletos: [
          'ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'CORTE_DUBLAGEM', 'CORTE_PONTE',
          'CORTE_LECTRA', 'CORTE_ATOM', 'CORTE_LASER',
          'TELAS', 'SERIGRAFIA', 'APOIO', 'COSTURA',
        ],
        liberado: true,
      },
      {
        modeloCodigo: '3080920', // Pegasus 40 Road
        codigoBarras: CODIGOS_ORDENS_DEMO.pegasus,
        prioridade: 'MEDIA',
        status: OrdemTesteStatus.LIBERADO_PRODUCAO,
        possuiCaixaTeste: true,
        diasAtras: 5,
        setorAtualTipo: null,
        setoresCompletos: [
          'ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'CORTE_DUBLAGEM', 'CORTE_PONTE',
          'CORTE_LECTRA', 'CORTE_ATOM', 'CORTE_LASER',
          'TELAS', 'SERIGRAFIA', 'APOIO', 'COSTURA',
          'MONTAGEM', 'LABORATORIO',
        ],
        liberado: true,
      },
      {
        modeloCodigo: '3060908', // Disruptor II Heritage
        codigoBarras: CODIGOS_ORDENS_DEMO.disruptor,
        prioridade: 'URGENTE',
        status: OrdemTesteStatus.EM_CORTE,
        possuiCaixaTeste: false,
        diasAtras: 2,
        setorAtualTipo: 'CORTE_LECTRA',
        setoresCompletos: [
          'ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'CORTE_DUBLAGEM',
        ],
        liberado: true,
      },
      {
        modeloCodigo: '3060400', // Riva Couro Nobre
        codigoBarras: CODIGOS_ORDENS_DEMO.riva,
        prioridade: 'MEDIA',
        status: OrdemTesteStatus.EM_RETRABALHO,
        possuiCaixaTeste: true,
        diasAtras: 4,
        setorAtualTipo: 'COSTURA',
        setoresCompletos: [
          'ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'CORTE_DUBLAGEM', 'CORTE_PONTE',
          'CORTE_LECTRA', 'APOIO',
        ],
        liberado: true,
      },
      {
        modeloCodigo: '3060410', // Soho Soft Leather
        codigoBarras: CODIGOS_ORDENS_DEMO.soho,
        prioridade: 'ALTA',
        status: OrdemTesteStatus.INSPECAO_QUALIDADE,
        possuiCaixaTeste: true,
        diasAtras: 3,
        setorAtualTipo: 'LABORATORIO',
        setoresCompletos: [
          'ALMOXARIFADO_MODELAGEM', 'NAVALHA', 'CORTE_DUBLAGEM', 'CORTE_PONTE',
          'CORTE_LECTRA', 'APOIO', 'COSTURA', 'MONTAGEM',
        ],
        liberado: true,
      },
      {
        modeloCodigo: '3060918', // KR6 Speed Pro
        codigoBarras: CODIGOS_ORDENS_DEMO.kr6,
        prioridade: 'BAIXA',
        status: OrdemTesteStatus.AGUARDANDO_MATERIAL,
        possuiCaixaTeste: false,
        diasAtras: 1,
        setorAtualTipo: null,
        setoresCompletos: [],
        liberado: false,
      },
    ];

    const ordensSalvasMap = new Map<string, OrdemTeste>();

    for (const cfg of ordensConfig) {
      const modelo = modelosMap.get(cfg.modeloCodigo);
      if (!modelo) continue;

      const rotasModelo = await rotaRepo.find({
        where: { modeloId: modelo.id, plantaId: plantaDemo.id },
        relations: { setor: true },
        order: { ordem: 'ASC' },
      });

      const slasPorSetor: Record<string, number> = {};
      const etapasSnapshot = rotasModelo.map((r) => {
        slasPorSetor[r.setorId] = r.slaAlvoMin;
        return {
          setorId: r.setorId,
          nome: r.setor?.nome || 'Setor',
          ordem: r.ordem,
          obrigatorio: r.obrigatorio,
          tipoExecucao: r.tipoExecucao,
          bipagemApenasSaida: r.bipagemApenasSaida,
        };
      });

      const rotaSnapshot = {
        versao: 1,
        plantaId: plantaDemo.id,
        etapas: etapasSnapshot,
        slasPorSetor,
      };

      const dataInicio = new Date(Date.now() - cfg.diasAtras * 24 * 3600 * 1000);
      const dataFimReal = cfg.status === OrdemTesteStatus.LIBERADO_PRODUCAO
        ? new Date(dataInicio.getTime() + 18 * 3600 * 1000)
        : null;

      const ordem = await ordemRepo.save(
        ordemRepo.create({
          modeloId: modelo.id,
          plantaId: plantaDemo.id,
          criadoPorId: criadorPcp.id,
          codigoBarras: cfg.codigoBarras,
          dataInicio,
          dataFimReal,
          prioridadePcp: cfg.prioridade,
          status: cfg.status,
          liberadoProducao: cfg.liberado,
          possuiCaixaTeste: cfg.possuiCaixaTeste,
          slasPorSetor,
          rotaVersao: 1,
          rotaSnapshot,
          observacoes: `Lote piloto de testes para ${modelo.nome}`,
        }),
      );

      // Gera os Tickets por setor para Lote Principal e Caixa Teste
      await AppDataSource.transaction(async (manager) => {
        await garantirTicketsSetorDaOrdem(manager, ordem);
      });

      ordensSalvasMap.set(cfg.codigoBarras, ordem);

      // Cria o histórico demonstrativo da nova ordem.
      const tiposLote = cfg.possuiCaixaTeste ? [TipoLote.LOTE_PRINCIPAL, TipoLote.CAIXA_TESTE] : [TipoLote.LOTE_PRINCIPAL];
      let tempoAcumuladoMin = 0;

      for (const setorTipo of cfg.setoresCompletos) {
        const setor = setoresPadraoMap.get(setorTipo);
        if (!setor) continue;

        // Duração sintética do histórico; o SLA da rota vem da configuração do setor.
        const duracaoMin = DURACAO_RASTREAMENTO_DEMO_MIN;

        for (const tipoLote of tiposLote) {
          const entrada = new Date(dataInicio.getTime() + tempoAcumuladoMin * 60 * 1000);
          const saida = new Date(entrada.getTime() + (duracaoMin - 5) * 60 * 1000);

          let opEntrada = operadorCorte;
          let opSaida = operadorCorte;
          if (setorTipo.includes('COSTURA')) {
            opEntrada = operadorCostura;
            opSaida = operadorCostura;
          } else if (setorTipo.includes('MONTAGEM')) {
            opEntrada = operadorMontagem;
            opSaida = operadorMontagem;
          } else if (setorTipo.includes('LABORATORIO')) {
            opEntrada = inspetoraQualidade;
            opSaida = inspetoraQualidade;
          }

          await rastreamentoRepo.save(
            rastreamentoRepo.create({
              ordemTesteId: ordem.id,
              plantaId: plantaDemo.id,
              setorId: setor.id,
              tipoLote,
              operadorEntradaId: opEntrada.id,
              operadorSaidaId: opSaida.id,
              dataEntrada: entrada,
              dataSaida: saida,
              tempoPermanenciaMin: duracaoMin - 5,
              tempoPausadoMin: 0,
              status: RastreamentoStatus.CONCLUIDO,
            }),
          );
        }
        tempoAcumuladoMin += duracaoMin;
      }

      // Adiciona o rastreamento em andamento se houver setor atual
      if (cfg.setorAtualTipo) {
        const setorAtual = setoresPadraoMap.get(cfg.setorAtualTipo);
        if (setorAtual) {
          const entradaAtual = new Date(dataInicio.getTime() + tempoAcumuladoMin * 60 * 1000);
          for (const tipoLote of tiposLote) {
            await rastreamentoRepo.save(
              rastreamentoRepo.create({
                ordemTesteId: ordem.id,
                plantaId: plantaDemo.id,
                setorId: setorAtual.id,
                tipoLote,
                operadorEntradaId: operadorMontagem.id,
                dataEntrada: entradaAtual,
                dataSaida: null,
                tempoPermanenciaMin: null,
                tempoPausadoMin: 0,
                status: RastreamentoStatus.EM_PROCESSO,
              }),
            );
          }
        }
      }
    }
    logger.info('[Demo] Ordens, tickets e rastreamentos demonstrativos criados.');

    // ------------------------------------------------------------------
    // PASSO 8/8: Ocorrências, inspeções e retrabalhos demonstrativos
    // ------------------------------------------------------------------
    logger.info('[DEMO 8/8] Ocorrências, inspeções e retrabalhos');
    const ocorrenciaRepo = AppDataSource.getRepository(OcorrenciaProducao);
    const inspecaoRepo = AppDataSource.getRepository(Inspecao);
    const divergenciaRepo = AppDataSource.getRepository(Divergencia);
    const retrabalhoRepo = AppDataSource.getRepository(Retrabalho);

    const ordemDisruptor = ordensSalvasMap.get(CODIGOS_ORDENS_DEMO.disruptor);
    const setorCorteLectra = setoresPadraoMap.get('CORTE_LECTRA')!;
    if (ordemDisruptor && setorCorteLectra) {
      await ocorrenciaRepo.save(
        ocorrenciaRepo.create({
          ordemTesteId: ordemDisruptor.id,
          setorId: setorCorteLectra.id,
          reportadoPorId: operadorCorte.id,
          titulo: 'Alinhamento óptico do cabeçote Lectra Vector',
          descricao: 'Feixe de laser guia com desvio de 0.8mm detectado no início do enfesto.',
          tipoOcorrencia: TipoOcorrencia.GARGALO_MAQUINA,
          gravidade: GravidadeOcorrencia.MEDIA,
          status: StatusOcorrencia.ABERTA,
          interrompeSla: true,
          dataOcorrencia: new Date(Date.now() - 4 * 3600 * 1000),
        }),
      );
    }

    const ordemAirMax = ordensSalvasMap.get(CODIGOS_ORDENS_DEMO.airMax);
    const setorMontagem = setoresPadraoMap.get('MONTAGEM')!;
    if (ordemAirMax && setorMontagem) {
      await ocorrenciaRepo.save(
        ocorrenciaRepo.create({
          ordemTesteId: ordemAirMax.id,
          setorId: setorMontagem.id,
          reportadoPorId: operadorMontagem.id,
          titulo: 'Atraso na chegada de adesivo base água',
          descricao: 'Aguardando lote de adesivo poliuretano homologado pela matriz.',
          tipoOcorrencia: TipoOcorrencia.FALTA_MATERIAL,
          gravidade: GravidadeOcorrencia.BAIXA,
          status: StatusOcorrencia.EM_ANALISE,
          interrompeSla: false,
          dataOcorrencia: new Date(Date.now() - 2 * 3600 * 1000),
        }),
      );
    }

    const ordemPegasus = ordensSalvasMap.get(CODIGOS_ORDENS_DEMO.pegasus);
    const setorLaboratorio = setoresPadraoMap.get('LABORATORIO')!;
    if (ordemPegasus && setorLaboratorio) {
      await inspecaoRepo.save(
        inspecaoRepo.create({
          ordemTesteId: ordemPegasus.id,
          inspetorId: inspetoraQualidade.id,
          setorId: setorLaboratorio.id,
          tipoInspecao: TipoInspecao.SAIDA_SETOR,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          dataInspecao: new Date(Date.now() - 12 * 3600 * 1000),
          resultado: ResultadoInspecao.APROVADO,
          observacoes: 'Aprovado em todos os testes dimensionais e de flexão contínua (50.000 ciclos).',
        }),
      );
    }

    const ordemRiva = ordensSalvasMap.get(CODIGOS_ORDENS_DEMO.riva);
    const setorCostura = setoresPadraoMap.get('COSTURA')!;
    if (ordemRiva && setorCostura) {
      const inspecaoFalha = await inspecaoRepo.save(
        inspecaoRepo.create({
          ordemTesteId: ordemRiva.id,
          inspetorId: inspetoraQualidade.id,
          setorId: setorCostura.id,
          tipoInspecao: TipoInspecao.SAIDA_SETOR,
          tipoLote: TipoLote.LOTE_PRINCIPAL,
          dataInspecao: new Date(Date.now() - 8 * 3600 * 1000),
          resultado: ResultadoInspecao.REPROVADO,
          observacoes: 'Desvio de paralelismo visível no pesponto externo da gáspea.',
        }),
      );

      const pecasRiva = await pecaRepo.find({
        where: { plantaId: plantaDemo.id, modeloId: ordemRiva.modeloId },
      });
      const pecaAfetada = pecasRiva[0];

      const divergencia = await divergenciaRepo.save(
        divergenciaRepo.create({
          ordemTesteId: ordemRiva.id,
          inspecaoId: inspecaoFalha.id,
          pecaId: pecaAfetada ? pecaAfetada.id : null,
          setorId: setorCostura.id,
          reportadoPorId: inspetoraQualidade.id,
          descricao: 'Desvio de 1.5mm no pesponto decorativo externo da gáspea.',
          tipoDivergencia: 'DIMENSIONAL',
          gravidade: 'MEDIA',
          resolvido: false,
        }),
      );

      if (pecaAfetada) {
        await retrabalhoRepo.save(
          retrabalhoRepo.create({
            divergenciaId: divergencia.id,
            ordemTesteId: ordemRiva.id,
            pecaId: pecaAfetada.id,
            setorOrigemId: setorCostura.id,
            setorDestinoId: setorCostura.id,
            responsavelId: operadorCostura.id,
            descricao: 'Desmanche e recostura com gabarito de pesponto ajustado.',
            status: 'EM_ANDAMENTO',
            dataInicio: new Date(Date.now() - 3 * 3600 * 1000),
          }),
        );
      }
    }
    logger.info('[OK] Ocorrências de chão de fábrica, inspeções e retrabalhos gravados.');
    logger.info('Seed demonstrativo concluído com sucesso.');
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : String(error) }, 'ERRO CRÍTICO DURANTE O SEEDING');
    process.exitCode = 1;
  } finally {
    await AppDataSource.destroy();
    logger.info('Conexão com o banco encerrada.');
  }
}

if (require.main === module) {
  try {
    assertDemoSeedAllowed();
    runSeed().catch((error) => {
      logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Falha no seed demonstrativo.');
      process.exitCode = 1;
    });
  } catch (error) {
    logger.error({ err: error instanceof Error ? error.message : String(error) }, 'Seed demonstrativo bloqueado.');
    process.exitCode = 1;
  }
}
