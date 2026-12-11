import { NextFunction, Request, Response, Router } from 'express';
import { AdminController } from '../controllers/admin.controller';
import { transicoesFluxoController } from '../controllers/transicoes-fluxo.controller';
import { exigirAlgumaPermissao, exigirAlgumaPermissaoOuAdminAutomacao, exigirAdminAutomacao, exigirPermissao } from '../middlewares/rbac.middleware';
import { uploadCsv } from '../middlewares/upload.middleware';
import { validateRequest } from '../middlewares/validateRequest';
import { idempotencyMiddleware } from '../middlewares/idempotency.middleware';
import {
  adminIdParamSchema,
  adminPerfilIdParamSchema,
  atualizarPecasModeloBodySchema,
  atualizarTransicaoBodySchema,
  auditoriaRbacQuerySchema,
  configOpcoesQuerySchema,
  createMarcaBodySchema,
  createModeloBodySchema,
  createModeloRascunhoBodySchema,
  createPerfilBodySchema,
  createUsuarioBodySchema,
  criarTransicaoBodySchema,
  listarPlantasQuerySchema,
  listarSetoresQuerySchema,
  patchPlantaBodySchema,
  patchSetorBodySchema,
  updateMarcaBodySchema,
  updateModeloBodySchema,
  updatePerfilBodySchema,
  updatePermissoesBodySchema,
  updatePrevisaoCorteBodySchema,
  updateUsuarioPerfilBodySchema,
  updateUsuarioPermissaoPausaSlaBodySchema,
} from '../schemas/admin.schema';

const router = Router();
const adminController = new AdminController();

function handleCsvUpload(optionalMultipart: boolean) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (optionalMultipart && !req.is('multipart/form-data')) {
      next();
      return;
    }

    uploadCsv.single('arquivo')(req, res, (err: unknown) => {
      if (err) {
        const message = err instanceof Error ? err.message : 'Falha ao processar upload do arquivo CSV.';
        res.status(400).json({ error: message, code: 'CSV_UPLOAD_ERROR' });
        return;
      }
      next();
    });
  };
}

/**
 * @swagger
 * /api/admin/usuarios:
 *   get:
 *     summary: Lista todos os usuários cadastrados no sistema (Admin)
 *     description: Retorna a listagem completa de usuários com controle de perfil. Apenas acessível por administradores.
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de usuários retornada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 $ref: '#/components/schemas/Usuario'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado (permissão de Admin necessária)
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/usuarios', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.getUsuarios);

/**
 * @swagger
 * /api/admin/usuarios:
 *   post:
 *     summary: Pré-cadastra um colaborador no sistema antes do primeiro login (Admin)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201: { description: Colaborador pré-cadastrado com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403: { description: Acesso negado }
 *       409: { description: Login corporativo já cadastrado }
 */
router.post(
  '/usuarios',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  idempotencyMiddleware(),
  validateRequest({ body: createUsuarioBodySchema }),
  adminController.createUsuario,
);

/**
 * @swagger
 * /api/admin/perfis:
 *   get:
 *     summary: Lista todos os perfis do sistema
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de perfis
 *       401:
 *         description: Não autorizado
 */
router.get('/perfis', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.getPerfis);

/**
 * @swagger
 * /api/admin/perfis:
 *   post:
 *     summary: Cria um perfil de acesso
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminCreatePerfilInput'
 *     responses:
 *       201: { description: Perfil criado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403: { description: Acesso restrito a administradores }
 *       409: { description: Nome duplicado ou reservado }
 */
router.post(
  '/perfis',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  validateRequest({ body: createPerfilBodySchema }),
  adminController.createPerfil,
);

/**
 * @swagger
 * /api/admin/perfis/{id}:
 *   patch:
 *     summary: Edita ou desativa um perfil de acesso
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminUpdatePerfilInput'
 *     responses:
 *       200: { description: Perfil atualizado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403: { description: Acesso restrito a administradores }
 *       404: { description: Perfil não encontrado }
 *       409: { description: Perfil protegido, nome duplicado ou usuários vinculados }
 */
router.patch(
  '/perfis/:id',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  validateRequest({ params: adminIdParamSchema, body: updatePerfilBodySchema }),
  adminController.updatePerfil,
);

/**
 * @swagger
 * /api/admin/perfis/{id}:
 *   delete:
 *     summary: Exclui um perfil customizado sem colaboradores vinculados
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Perfil excluído }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403: { description: Acesso restrito a administradores }
 *       404: { description: Perfil não encontrado }
 *       409: { description: Perfil protegido ou possui usuários vinculados }
 */
router.delete(
  '/perfis/:id',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  validateRequest({ params: adminIdParamSchema }),
  adminController.deletePerfil,
);

/**
 * @swagger
 * /api/admin/setores:
 *   get:
 *     summary: Lista todos os setores do sistema
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: incluirInativos
 *         schema: { type: boolean }
 *         description: Quando true, inclui setores inativos.
 *     responses:
 *       200:
 *         description: Lista de setores
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Não autorizado
 */
router.get(
  '/setores',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'TELA_BIPAGEM', 'TELA_INSPECAO_QUALIDADE', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES', 'TELA_CONFIGURACOES',
  ]),
  validateRequest({ query: listarSetoresQuerySchema }),
  adminController.getSetores,
);

/**
 * @swagger
 * /api/admin/setores/{id}:
 *   patch:
 *     summary: Atualiza propriedades de um setor
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminPatchSetorInput'
 *     responses:
 *       200: { description: Setor atualizado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Setor não encontrado }
 */
router.patch(
  '/setores/:id',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
  ]),
  validateRequest({ params: adminIdParamSchema, body: patchSetorBodySchema }),
  adminController.patchSetor,
);

/**
 * @swagger
 * /api/admin/config-opcoes:
 *   get:
 *     summary: "Lista config_opcoes filtradas por categoria (ex: setor_tipo)"
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: categoria
 *         schema: { type: string }
 *         description: Filtrar por valor da categoria (ex. setor_tipo)
 *     responses:
 *       200:
 *         description: Lista de opções
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Não autorizado
 */
router.get(
  '/config-opcoes',
  exigirAlgumaPermissao([
    'TELA_GESTAO_ORDENS', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_BIPAGEM', 'TELA_CATALOGO_MODELOS',
  ]),
  validateRequest({ query: configOpcoesQuerySchema }),
  adminController.getConfigOpcoes,
);

/**
 * @swagger
 * /api/admin/modelos:
 *   get:
 *     summary: Lista todos os modelos ativos (para dropdowns de Gestão de Ordens)
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de modelos ativos
 *       401:
 *         description: Não autorizado
 */
router.get('/modelos', exigirAlgumaPermissao([
  'TELA_GESTAO_ORDENS', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CATALOGO_MODELOS',
]), adminController.getModelos);

/**
 * @swagger
 * /api/admin/plantas:
 *   get:
 *     summary: Lista todas as plantas industriais ativas (para dropdowns de Gestão de Ordens)
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: incluirInativas
 *         schema: { type: boolean }
 *         description: Quando true, inclui plantas inativas.
 *     responses:
 *       200:
 *         description: Lista de plantas ativas
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Não autorizado
 */
router.get(
  '/plantas',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_ORDENS', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CONSTRUTOR_ROTA', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC', 'TELA_CONFIGURACOES']),
  validateRequest({ query: listarPlantasQuerySchema }),
  adminController.getPlantas,
);

/**
 * @swagger
 * /api/admin/plantas/{id}:
 *   patch:
 *     summary: Atualiza dados cadastrais ou status de uma planta industrial
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminPatchPlantaInput'
 *     responses:
 *       200: { description: Planta atualizada }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Planta não encontrada }
 */
router.patch(
  '/plantas/:id',
  exigirAdminAutomacao,
  validateRequest({ params: adminIdParamSchema, body: patchPlantaBodySchema }),
  adminController.patchPlanta,
);

/**
 * @swagger
 * /api/admin/transicoes-fluxo:
 *   get:
 *     summary: Lista todas as regras de transição de fluxo da esteira
 *     tags: [Admin]
 */
router.get('/transicoes-fluxo', exigirAlgumaPermissaoOuAdminAutomacao([
  'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES', 'TELA_TORRE_CONTROLE',
]), transicoesFluxoController.listarTodasTransicoes);

/**
 * @swagger
 * /api/admin/transicoes-fluxo:
 *   post:
 *     summary: Cria uma nova regra de transição de fluxo da esteira
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminCriarTransicaoInput'
 *     responses:
 *       201: { description: Regra da esteira criada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       409: { description: Regra duplicada }
 */
router.post(
  '/transicoes-fluxo',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
  ]),
  validateRequest({ body: criarTransicaoBodySchema }),
  transicoesFluxoController.criarTransicao,
);

/**
 * @swagger
 * /api/admin/transicoes-fluxo/{id}:
 *   delete:
 *     summary: Exclui uma regra de transição de fluxo da esteira
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Regra da esteira excluída com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Transição de fluxo não encontrada }
 */
router.delete(
  '/transicoes-fluxo/:id',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
  ]),
  validateRequest({ params: adminIdParamSchema }),
  transicoesFluxoController.excluirTransicao,
);

/**
 * @swagger
 * /api/admin/transicoes-fluxo/{id}:
 *   patch:
 *     summary: Atualiza regras de uma transição de fluxo
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminAtualizarTransicaoInput'
 *     responses:
 *       200: { description: Transição atualizada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Transição de fluxo não encontrada }
 */
router.patch(
  '/transicoes-fluxo/:id',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
  ]),
  validateRequest({ params: adminIdParamSchema, body: atualizarTransicaoBodySchema }),
  transicoesFluxoController.atualizarTransicao,
);

/**
 * @swagger
 * /api/admin/marcas:
 *   get:
 *     summary: Lista todas as marcas ativas (para dropdowns de Novo Modelo)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de marcas ativas
 *       401:
 *         description: Não autorizado
 */
router.get('/marcas', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_CATALOGO_MODELOS', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CONFIGURACOES', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC']), adminController.getMarcas);

/**
 * Operações administrativas do catálogo de marcas. Escritas exigem permissão
 * de edição do catálogo ou do fluxo de nova ordem; referências históricas ficam preservadas.
 */
router.get('/marcas/gerenciamento', exigirAlgumaPermissaoOuAdminAutomacao([
  'TELA_CATALOGO_MODELOS', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CONFIGURACOES', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC',
]), adminController.getTodasMarcas);

/**
 * @swagger
 * /api/admin/marcas:
 *   post:
 *     summary: Cria uma nova marca no catálogo
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminCreateMarcaInput'
 *     responses:
 *       201: { description: Marca criada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       409: { description: Marca duplicada }
 */
router.post(
  '/marcas',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'EDITAR_TELA_CATALOGO_MODELOS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC',
  ]),
  validateRequest({ body: createMarcaBodySchema }),
  adminController.createMarca,
);

/**
 * @swagger
 * /api/admin/marcas/{id}:
 *   patch:
 *     summary: Atualiza nome ou status de uma marca
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminUpdateMarcaInput'
 *     responses:
 *       200: { description: Marca atualizada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Marca não encontrada }
 *       409: { description: Marca duplicada }
 */
router.patch(
  '/marcas/:id',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'EDITAR_TELA_CATALOGO_MODELOS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC',
  ]),
  validateRequest({ params: adminIdParamSchema, body: updateMarcaBodySchema }),
  adminController.updateMarca,
);

/**
 * @swagger
 * /api/admin/marcas/{id}:
 *   delete:
 *     summary: Exclui uma marca não vinculada a modelos ou templates
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Marca excluída com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Marca não encontrada }
 *       409: { description: Marca em uso por modelos ou templates }
 */
router.delete(
  '/marcas/:id',
  exigirAlgumaPermissaoOuAdminAutomacao([
    'EDITAR_TELA_CATALOGO_MODELOS', 'EDITAR_TELA_NOVA_ORDEM_TESTE', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC',
  ]),
  validateRequest({ params: adminIdParamSchema }),
  adminController.deleteMarca,
);

/**
 * @swagger
 * /api/admin/modelos/catalogo:
 *   get:
 *     summary: Lista TODOS os modelos do catálogo (com ou sem ordem de teste)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Catálogo completo de modelos
 *       401:
 *         description: Não autorizado
 */
router.get('/modelos/catalogo', exigirAlgumaPermissao([
  'TELA_CATALOGO_MODELOS', 'TELA_GESTAO_ORDENS', 'TELA_NOVA_ORDEM_TESTE',
]), adminController.getAllModelos);

/**
 * @swagger
 * /api/admin/modelos/rascunho:
 *   post:
 *     summary: Cadastra um modelo em modo rascunho para o PCP
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminCreateModeloRascunhoInput'
 *     responses:
 *       201: { description: Modelo rascunho criado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       409: { description: Código de produto duplicado }
 */
router.post(
  '/modelos/rascunho',
  exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'),
  validateRequest({ body: createModeloRascunhoBodySchema }),
  (req, res) => adminController.createModeloRascunho(req, res),
);

/**
 * @swagger
 * /api/admin/modelos/{id}/previsao-corte:
 *   patch:
 *     summary: Atualiza a previsão de corte de um modelo sem ordem criada
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminUpdatePrevisaoCorteInput'
 *     responses:
 *       200: { description: Previsão de corte atualizada }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Modelo não encontrado }
 */
router.patch(
  '/modelos/:id/previsao-corte',
  exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'),
  validateRequest({ params: adminIdParamSchema, body: updatePrevisaoCorteBodySchema }),
  (req, res) => adminController.updatePrevisaoCorteModelo(req, res),
);

/**
 * @swagger
 * /api/admin/modelos/importar-ficha-tecnica/preview:
 *   post:
 *     summary: Gera prévia estruturada da Ficha Técnica bruta (CTORE002 CSV) sem gravar
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [arquivo]
 *             properties:
 *               arquivo:
 *                 type: string
 *                 format: binary
 *               plantaId:
 *                 type: string
 *                 format: uuid
 *               marcaId:
 *                 type: string
 *                 format: uuid
 *               incluirPreFabricado:
 *                 type: boolean
 *               incluirVulcanizado:
 *                 type: boolean
 *               pecasOverrides:
 *                 type: string
 *                 description: JSON mapa { catalogoPecaId|numero -> setorCorteOpcaoId }
 *               slasPorSetor:
 *                 type: string
 *                 description: JSON mapa { setorId -> slaAlvoMin }
 *     responses:
 *       200:
 *         description: Prévia gerada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/FichaTecnicaPreviewResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403:
 *         description: Acesso negado (permissão ADMINISTRAR_MODELOS necessária)
 */
router.post(
  '/modelos/importar-ficha-tecnica/preview',
  exigirAlgumaPermissaoOuAdminAutomacao(['ADMINISTRAR_MODELOS']),
  handleCsvUpload(false),
  (req, res) => adminController.previewImportarFichaTecnica(req, res),
);

/**
 * @swagger
 * /api/admin/modelos/importar-ficha-tecnica:
 *   post:
 *     summary: Importa Ficha Técnica do ERP (CSV bruto CTORE002 ou JSON confirmado da prévia)
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [arquivo]
 *             properties:
 *               arquivo:
 *                 type: string
 *                 format: binary
 *               plantaId:
 *                 type: string
 *                 format: uuid
 *               marcaId:
 *                 type: string
 *                 format: uuid
 *               incluirPreFabricado:
 *                 type: boolean
 *               incluirVulcanizado:
 *                 type: boolean
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/FichaTecnicaImportJsonInput'
 *     responses:
 *       201:
 *         description: Modelo importado/criado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/FichaTecnicaImportResponse'
 *       200:
 *         description: Modelo atualizado com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/FichaTecnicaImportResponse'
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403:
 *         description: Acesso negado (permissão ADMINISTRAR_MODELOS ou escopo de planta inválido)
 */
router.post(
  '/modelos/importar-ficha-tecnica',
  exigirAlgumaPermissaoOuAdminAutomacao(['ADMINISTRAR_MODELOS']),
  idempotencyMiddleware(),
  handleCsvUpload(true),
  (req, res) => adminController.importarFichaTecnica(req, res),
);

/**
 * @swagger
 * /api/admin/modelos/{id}:
 *   get:
 *     summary: Obtém detalhes de um modelo pelo identificador
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     responses:
 *       200: { description: Modelo encontrado }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Modelo não encontrado }
 */
router.get(
  '/modelos/:id',
  exigirAlgumaPermissao([
    'TELA_GESTAO_ORDENS', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CATALOGO_MODELOS',
  ]),
  validateRequest({ params: adminIdParamSchema }),
  adminController.getModeloPorId,
);

router.put(
  '/modelos/:id',
  exigirAlgumaPermissao(['EDITAR_TELA_CATALOGO_MODELOS']),
  validateRequest({ params: adminIdParamSchema, body: updateModeloBodySchema }),
  adminController.updateModelo,
);

router.delete(
  '/modelos/:id',
  exigirAlgumaPermissao(['EDITAR_TELA_CATALOGO_MODELOS']),
  validateRequest({ params: adminIdParamSchema }),
  adminController.inativarModelo,
);

/**
 * @swagger
 * /api/admin/modelos/{id}/pecas:
 *   put:
 *     summary: Atualiza a lista de peças e setores de corte de um modelo
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminAtualizarPecasModeloInput'
 *     responses:
 *       200: { description: Peças atualizadas com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       404: { description: Modelo não encontrado }
 */
router.put(
  '/modelos/:id/pecas',
  exigirAlgumaPermissao([
    'EDITAR_TELA_CATALOGO_MODELOS', 'CONFIGURAR_MODELO_ORDEM',
  ]),
  validateRequest({ params: adminIdParamSchema, body: atualizarPecasModeloBodySchema }),
  adminController.atualizarPecasModelo,
);

/**
 * @swagger
 * /api/admin/modelos:
 *   post:
 *     summary: Cria um novo modelo no catálogo
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminCreateModeloInput'
 *     responses:
 *       201:
 *         description: Modelo criado com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       409:
 *         description: Código de produto já existe
 */
router.post(
  '/modelos',
  exigirAlgumaPermissao([
    'EDITAR_TELA_CATALOGO_MODELOS',
  ]),
  validateRequest({ body: createModeloBodySchema }),
  adminController.createModelo,
);

router.get('/permissoes/catalogo', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.getCatalogoPermissoes);

/**
 * @swagger
 * /api/admin/auditoria/rbac:
 *   get:
 *     summary: Lista registros de auditoria RBAC paginados
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: offset
 *         schema: { type: integer, minimum: 0, maximum: 100000, default: 0 }
 *       - in: query
 *         name: limit
 *         schema: { type: integer, minimum: 1, maximum: 100, default: 30 }
 *     responses:
 *       200: { description: Auditoria RBAC retornada com sucesso }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.get(
  '/auditoria/rbac',
  exigirAdminAutomacao,
  validateRequest({ query: auditoriaRbacQuerySchema }),
  adminController.getAuditoriaRbac,
);

/**
 * @swagger
 * /api/admin/permissoes/{perfilId}:
 *   get:
 *     summary: Obtém a matriz de permissões para um determinado perfil
 *     description: Retorna todas as permissões associadas a um perfil, incluindo privilégios por setor do chão de fábrica (RBAC).
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: perfilId
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID do perfil para buscar as permissões
 *     responses:
 *       200:
 *         description: Matriz de permissões retornada com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id: { type: string, format: uuid }
 *                   perfilId: { type: string, format: uuid }
 *                   setorId: { type: string, format: uuid, nullable: true }
 *                   acao: { type: string }
 *                   permitido: { type: boolean }
 *                   createdAt: { type: string, format: date-time }
 *                   updatedAt: { type: string, format: date-time }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado (permissão de Admin necessária)
 *       500:
 *         description: Erro interno do servidor
 */
router.get(
  '/permissoes/:perfilId',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  validateRequest({ params: adminPerfilIdParamSchema }),
  adminController.getPermissoes,
);

/**
 * @swagger
 * /api/admin/permissoes:
 *   put:
 *     summary: Altera ou cria dinamicamente permissões RBAC de perfis (Upsert)
 *     description: Permite conceder ou revogar o acesso a ações específicas nos setores do chão de fábrica.
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             oneOf:
 *               - type: array
 *                 minItems: 1
 *                 maxItems: 500
 *                 items:
 *                   $ref: '#/components/schemas/AdminUpdatePermissaoItemInput'
 *               - $ref: '#/components/schemas/AdminUpdatePermissaoItemInput'
 *     responses:
 *       200:
 *         description: Permissões atualizadas com sucesso
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id: { type: string, format: uuid }
 *                   perfilId: { type: string, format: uuid }
 *                   setorId: { type: string, format: uuid, nullable: true }
 *                   acao: { type: string }
 *                   permitido: { type: boolean }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado (permissão de Admin necessária)
 *       500:
 *         description: Erro interno do servidor
 */
router.put(
  '/permissoes',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  validateRequest({ body: updatePermissoesBodySchema }),
  adminController.updatePermissoes,
);

/**
 * @swagger
 * /api/admin/usuarios/{id}/perfil:
 *   put:
 *     summary: Atualiza o perfil de acesso de um usuário (Admin)
 *     description: Altera o crachá/perfil associado a um funcionário. Apenas acessível por administradores.
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: ID do usuário a ser atualizado
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminUpdateUsuarioPerfilInput'
 *     responses:
 *       200:
 *         description: Perfil do usuário atualizado com sucesso
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado
 *       404:
 *         description: Usuário ou perfil não encontrado
 *       500:
 *         description: Erro interno do servidor
 */
router.put(
  '/usuarios/:id/perfil',
  exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']),
  validateRequest({ params: adminIdParamSchema, body: updateUsuarioPerfilBodySchema }),
  adminController.updateUsuarioPerfil,
);

/**
 * @swagger
 * /api/admin/usuarios/{id}/permissao-pausa-sla:
 *   patch:
 *     summary: Atualiza permissão individual do usuário para pausar SLA
 *     tags: [Admin]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string, format: uuid }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/AdminUpdatePausaSlaInput'
 *     responses:
 *       200: { description: Permissão de pausa de SLA atualizada }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 *       403: { description: Acesso restrito à equipe de automação }
 *       404: { description: Usuário não encontrado }
 */
router.patch(
  '/usuarios/:id/permissao-pausa-sla',
  exigirAdminAutomacao,
  validateRequest({ params: adminIdParamSchema, body: updateUsuarioPermissaoPausaSlaBodySchema }),
  adminController.updateUsuarioPermissaoPausaSla,
);

export default router;
