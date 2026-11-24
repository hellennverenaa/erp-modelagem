import { Router } from 'express';
import { AdminController } from '../controllers/admin.controller';
import { transicoesFluxoController } from '../controllers/transicoes-fluxo.controller';
import { exigirAlgumaPermissao, exigirAlgumaPermissaoOuAdminAutomacao, exigirAdminAutomacao, exigirPermissao } from '../middlewares/rbac.middleware';

const router = Router();
const adminController = new AdminController();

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
 *             type: object
 *             required: [nome]
 *             properties:
 *               nome: { type: string, example: "OPERACAO_CORTE" }
 *               descricao: { type: string, nullable: true }
 *     responses:
 *       201: { description: Perfil criado }
 *       400: { description: Dados inválidos }
 *       403: { description: Acesso restrito a administradores }
 *       409: { description: Nome duplicado ou reservado }
 */
router.post('/perfis', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.createPerfil);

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
 *             type: object
 *             properties:
 *               nome: { type: string }
 *               descricao: { type: string, nullable: true }
 *               ativo: { type: boolean }
 *     responses:
 *       200: { description: Perfil atualizado }
 *       400: { description: Dados inválidos }
 *       403: { description: Acesso restrito a administradores }
 *       404: { description: Perfil não encontrado }
 *       409: { description: Perfil protegido, nome duplicado ou usuários vinculados }
 */
router.patch('/perfis/:id', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.updatePerfil);

/**
 * @swagger
 * /api/admin/setores:
 *   get:
 *     summary: Lista todos os setores do sistema
 *     tags:
 *       - Admin
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lista de setores
 *       401:
 *         description: Não autorizado
 */
router.get('/setores', exigirAlgumaPermissaoOuAdminAutomacao([
  'TELA_BIPAGEM', 'TELA_INSPECAO_QUALIDADE', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
]), adminController.getSetores);

router.patch('/setores/:id', exigirAlgumaPermissaoOuAdminAutomacao([
  'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
]), adminController.patchSetor);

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
 *       401:
 *         description: Não autorizado
 */
router.get('/config-opcoes', exigirAlgumaPermissao([
  'TELA_GESTAO_ORDENS', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_BIPAGEM',
]), adminController.getConfigOpcoes);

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
 *     responses:
 *       200:
 *         description: Lista de plantas ativas
 *       401:
 *         description: Não autorizado
 */
router.get('/plantas', exigirAlgumaPermissao(['TELA_GESTAO_ORDENS', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CONSTRUTOR_ROTA', 'ADMINISTRAR_CONFIGURACOES', 'TELA_GESTAO_RBAC']), adminController.getPlantas);

router.patch('/plantas/:id', exigirAlgumaPermissaoOuAdminAutomacao([
  'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
]), adminController.patchPlanta);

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
 * /api/admin/transicoes-fluxo/{id}:
 *   patch:
 *     summary: Atualiza regras de uma transição de fluxo
 *     tags: [Admin]
 */
router.patch('/transicoes-fluxo/:id', exigirAlgumaPermissaoOuAdminAutomacao([
  'TELA_GESTAO_RBAC', 'ADMINISTRAR_CONFIGURACOES',
]), transicoesFluxoController.atualizarTransicao);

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
router.get('/marcas', exigirAlgumaPermissao(['TELA_CATALOGO_MODELOS', 'TELA_NOVA_ORDEM_TESTE']), adminController.getMarcas);

/**
 * Operações administrativas do catálogo de marcas. Escritas exigem permissão
 * de edição do catálogo ou do fluxo de nova ordem; referências históricas ficam preservadas.
 */
router.get('/marcas/gerenciamento', exigirAlgumaPermissao([
  'TELA_CATALOGO_MODELOS', 'TELA_NOVA_ORDEM_TESTE',
]), adminController.getTodasMarcas);
router.post('/marcas', exigirAlgumaPermissao([
  'EDITAR_TELA_CATALOGO_MODELOS', 'EDITAR_TELA_NOVA_ORDEM_TESTE',
]), adminController.createMarca);
router.patch('/marcas/:id', exigirAlgumaPermissao([
  'EDITAR_TELA_CATALOGO_MODELOS', 'EDITAR_TELA_NOVA_ORDEM_TESTE',
]), adminController.updateMarca);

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
router.post('/modelos/rascunho', exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'), (req, res) => adminController.createModeloRascunho(req, res));
router.patch('/modelos/:id/previsao-corte', exigirPermissao('EDITAR_TELA_NOVA_ORDEM_TESTE'), (req, res) => adminController.updatePrevisaoCorteModelo(req, res));
router.get('/modelos/:id', exigirAlgumaPermissao([
  'TELA_GESTAO_ORDENS', 'TELA_CONSTRUTOR_ROTA', 'TELA_NOVA_ORDEM_TESTE', 'TELA_CATALOGO_MODELOS',
]), adminController.getModeloPorId);
router.put('/modelos/:id/pecas', exigirAlgumaPermissao([
  'EDITAR_TELA_CATALOGO_MODELOS', 'CONFIGURAR_MODELO_ORDEM',
]), adminController.atualizarPecasModelo);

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
 *             type: object
 *             required: [marcaId, codigoProduto, nome]
 *             properties:
 *               marcaId: { type: string, format: uuid }
 *               codigoProduto: { type: string, example: "2056985" }
 *               nome: { type: string, example: "KR LITE" }
 *     responses:
 *       201:
 *         description: Modelo criado com sucesso
 *       400:
 *         description: Dados inválidos
 *       409:
 *         description: Código de produto já existe
 */
router.post('/modelos', exigirAlgumaPermissao([
  'EDITAR_TELA_CATALOGO_MODELOS',
]), adminController.createModelo);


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
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado (permissão de Admin necessária)
 *       500:
 *         description: Erro interno do servidor
 */
router.get('/permissoes/catalogo', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.getCatalogoPermissoes);
router.get('/auditoria/rbac', exigirAdminAutomacao, adminController.getAuditoriaRbac);
router.get('/permissoes/:perfilId', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.getPermissoes);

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
 *             type: array
 *             items:
 *               type: object
 *               required:
 *                 - perfilId
 *                 - acao
 *                 - permitido
 *               properties:
 *                 perfilId:
 *                   type: string
 *                   format: uuid
 *                   example: "550e8400-e29b-41d4-a716-446655440000"
 *                 setorId:
 *                   type: string
 *                   format: uuid
 *                   nullable: true
 *                   example: null
 *                 acao:
 *                   type: string
 *                   example: "BIPAR_ENTRADA"
 *                 permitido:
 *                   type: boolean
 *                   example: true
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
 *         description: Erro de validação ou dados incompletos
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado (permissão de Admin necessária)
 *       500:
 *         description: Erro interno do servidor
 */
router.put('/permissoes', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.updatePermissoes);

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
 *             type: object
 *             required:
 *               - perfilId
 *             properties:
 *               perfilId:
 *                 type: string
 *                 format: uuid
 *                 example: "550e8400-e29b-41d4-a716-446655440000"
 *     responses:
 *       200:
 *         description: Perfil do usuário atualizado com sucesso
 *       400:
 *         description: Dados incompletos
 *       401:
 *         description: Token JWT inválido ou ausente
 *       403:
 *         description: Acesso negado
 *       404:
 *         description: Usuário ou perfil não encontrado
 *       500:
 *         description: Erro interno do servidor
 */
router.put('/usuarios/:id/perfil', exigirAlgumaPermissaoOuAdminAutomacao(['TELA_GESTAO_RBAC']), adminController.updateUsuarioPerfil);
router.patch('/usuarios/:id/permissao-pausa-sla', exigirAdminAutomacao, adminController.updateUsuarioPermissaoPausaSla);

export default router;
