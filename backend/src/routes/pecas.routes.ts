import { Router } from 'express';
import { pecasController } from '../controllers/pecas.controller';
import { exigirAlgumaPermissao, exigirPermissao } from '../middlewares/rbac.middleware';

const router = Router();

router.get(
  '/modelo/:modeloId',
  exigirAlgumaPermissao([
    'TELA_CATALOGO_MODELOS',
    'TELA_CATALOGO_PECAS',
    'TELA_GESTAO_ORDENS',
    'TELA_NOVA_ORDEM_TESTE',
  ]),
  pecasController.getPecasPorModelo,
);

router.post(
  '/modelo/:modeloId',
  exigirAlgumaPermissao(['EDITAR_TELA_CATALOGO_MODELOS', 'CONFIGURAR_MODELO_ORDEM']),
  pecasController.postPecasPorModelo,
);

router.get(
  '/',
  exigirAlgumaPermissao(['TELA_CATALOGO_PECAS', 'TELA_NOVA_ORDEM_TESTE']),
  pecasController.getCatalogoPecas,
);

router.post(
  '/',
  exigirPermissao('EDITAR_TELA_CATALOGO_PECAS'),
  pecasController.createCatalogoPeca,
);

export default router;
