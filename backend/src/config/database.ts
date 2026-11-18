import 'reflect-metadata';
import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import * as path from 'path';
import { Planta } from '../entities/Planta';
import { Setor } from '../entities/Setor';
import { EstacaoTrabalho } from '../entities/EstacaoTrabalho';
import { Perfil } from '../entities/Perfil';
import { PerfilPermissao } from '../entities/PerfilPermissao';
import { Usuario } from '../entities/Usuario';
import { Marca } from '../entities/Marca';
import { Modelo } from '../entities/Modelo';
import { Peca } from '../entities/Peca';
import { RotaModelo } from '../entities/RotaModelo';
import { OrdemTeste } from '../entities/OrdemTeste';
import { Rastreamento } from '../entities/Rastreamento';
import { EtapaApoio } from '../entities/EtapaApoio';
import { EtapaCorte } from '../entities/EtapaCorte';
import { ChecklistTemplate } from '../entities/ChecklistTemplate';
import { ChecklistTemplateItem } from '../entities/ChecklistTemplateItem';
import { Checklist } from '../entities/Checklist';
import { ChecklistItem } from '../entities/ChecklistItem';
import { Inspecao } from '../entities/Inspecao';
import { InspecaoPeca } from '../entities/InspecaoPeca';
import { Divergencia } from '../entities/Divergencia';
import { Retrabalho } from '../entities/Retrabalho';
import { ConfigCategoria } from '../entities/ConfigCategoria';
import { ConfigOpcao } from '../entities/ConfigOpcao';
import { ValidacaoSetor } from '../entities/ValidacaoSetor';
import { AprovacaoFinal } from '../entities/AprovacaoFinal';
import { Email } from '../entities/Email';
import { Anexo } from '../entities/Anexo';
import { AuditLog } from '../entities/AuditLog';
import { InsightQualidade } from '../entities/InsightQualidade';
import { OcorrenciaProducao } from '../entities/OcorrenciaProducao';
import { DossieModelo } from '../entities/DossieModelo';
import { CatalogoPeca } from '../entities/CatalogoPeca';
import { CatalogoItemChecklist } from '../entities/CatalogoItemChecklist';
import { EtapaCortePeca } from '../entities/EtapaCortePeca';
import { RbacCatalogItem } from '../entities/RbacCatalogItem';
import { TicketSetor } from '../entities/TicketSetor';
import { ConfiguracaoSistema } from '../entities/ConfiguracaoSistema';
import { ConfiguracaoHistorico } from '../entities/ConfiguracaoHistorico';
import { TransicaoFluxo } from '../entities/TransicaoFluxo';
import { EventoTransferencia } from '../entities/EventoTransferencia';

// Carrega as variáveis de ambiente do arquivo .env
dotenv.config({
  path: process.env.DOTENV_CONFIG_PATH || path.resolve(__dirname, '../../.env'),
});

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL não configurada.');
}
const connectionUrl = new URL(databaseUrl);
connectionUrl.searchParams.delete('schema');

export const AppDataSource = new DataSource({
  type: 'postgres',
  url: connectionUrl.toString(),
  schema: 'erp_modelagem',
  extra: {
    options: '-c search_path=erp_modelagem,public',
    max: Number(process.env.DB_POOL_MAX || 25),
    idleTimeoutMillis: Number(process.env.DB_POOL_IDLE_TIMEOUT_MS || 30000),
    connectionTimeoutMillis: Number(process.env.DB_POOL_CONN_TIMEOUT_MS || 5000),
  },
  synchronize: false,
  logging: ["error"],
  entities: [
    Planta,
    Setor,
    EstacaoTrabalho,
    Perfil,
    PerfilPermissao,
    Usuario,
    Marca,
    Modelo,
    Peca,
    RotaModelo,
    OrdemTeste,
    Rastreamento,
    EtapaApoio,
    EtapaCorte,
    EtapaCortePeca,
    ChecklistTemplate,
    ChecklistTemplateItem,
    Checklist,
    ChecklistItem,
    Inspecao,
    InspecaoPeca,
    Divergencia,
    Retrabalho,
    ConfigCategoria,
    ConfigOpcao,
    ValidacaoSetor,
    AprovacaoFinal,
    Email,
    Anexo,
    AuditLog,
    InsightQualidade,
    OcorrenciaProducao,
    DossieModelo,
    CatalogoPeca,
    CatalogoItemChecklist,
    RbacCatalogItem,
    TicketSetor,
    ConfiguracaoSistema,
    ConfiguracaoHistorico,
    TransicaoFluxo,
    EventoTransferencia,
  ],
  migrations: [__dirname + '/../migrations/**/*.{js,ts}'],
  subscribers: [],
});
