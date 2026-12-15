import {
  Entity,
  PrimaryColumn,
  BeforeInsert,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  VersionColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { uuidv7 } from 'uuidv7';
import { Modelo } from './Modelo';
import { Planta } from './Planta';
import { Usuario } from './Usuario';
import { Rastreamento } from './Rastreamento';
import { TicketSetor } from './TicketSetor';
import { EventoTransferencia } from './EventoTransferencia';

export enum OrdemTesteStatus {
  AGUARDANDO_MODELAGEM         = 'AGUARDANDO_MODELAGEM',
  AGUARDANDO_MATERIAL         = 'AGUARDANDO_MATERIAL',
  CONFERENCIA_INICIAL         = 'CONFERENCIA_INICIAL',
  AGUARDANDO_VALIDACAO        = 'AGUARDANDO_VALIDACAO',
  EM_CORTE                    = 'EM_CORTE',
  INSPECAO_QUALIDADE          = 'INSPECAO_QUALIDADE',
  EM_RETRABALHO               = 'EM_RETRABALHO',
  SERIGRAFIA                  = 'SERIGRAFIA',
  APOIO                       = 'APOIO',
  BORDADO                     = 'BORDADO',
  COSTURA_PROGRAMADA          = 'COSTURA_PROGRAMADA',
  COSTURA                     = 'COSTURA',
  PRE_FABRICADO               = 'PRE_FABRICADO',
  MONTAGEM                    = 'MONTAGEM',
  VULCANIZADO                 = 'VULCANIZADO',
  LABORATORIO                 = 'LABORATORIO',
  AGUARDANDO_RESULTADO_FINAL  = 'AGUARDANDO_RESULTADO_FINAL', // v3.4 Reunião de Consenso
  APROVACAO_CONCESSAO         = 'APROVACAO_CONCESSAO',
  APROVADO                    = 'APROVADO',
  REPROVADO                   = 'REPROVADO',
  LIBERADO_PRODUCAO           = 'LIBERADO_PRODUCAO',
}

export interface OrdemRotaSnapshot {
  versao: number;
  plantaId: string;
  etapas: Array<{
    setorId: string;
    nome: string;
    ordem: number;
    obrigatorio: boolean;
    tipoExecucao: string;
    bipagemApenasSaida: boolean;
  }>;
  slasPorSetor: Record<string, number>;
}

@Index('uq_ordens_teste_planta_id_id', ['plantaId', 'id'], { unique: true })
@Entity({ name: 'ordens_teste' })
@Index('idx_ordem_teste_planta_status_created', ['plantaId', 'status', 'createdAt'])
@Index('idx_ordem_teste_status_data_inicio', ['status', 'dataInicio'])
@Index('idx_ordens_teste_planta_modelo', ['plantaId', 'modeloId'])
export class OrdemTeste {
  @PrimaryColumn('uuid')
  id: string;

  @BeforeInsert()
  gerarId() {
    if (!this.id) {
      this.id = uuidv7();
    }
  }

  // Keep planta before the composite model relation: TypeORM reuses planta_id in its join metadata.
  // Planta onde o teste de produção será executado
  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  // Modelo a ser testado nesta Ordem de Teste
  @ManyToOne(() => Modelo, (modelo) => modelo.ordensTeste, {
    nullable: false,
    onDelete: 'RESTRICT',
    persistence: false,
  })
  @JoinColumn([
    {
      name: 'planta_id',
      referencedColumnName: 'plantaId',
      foreignKeyConstraintName: 'fk_ordens_teste_planta_modelo',
    },
    { name: 'modelo_id', referencedColumnName: 'id' },
  ])
  modelo: Modelo;

  @Column({ name: 'modelo_id', type: 'uuid' })
  modeloId: string;

  // Usuário que criou a ordem de teste (geralmente PCP ou Modelista)
  @ManyToOne(() => Usuario, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'criado_por_id' })
  criadoPor: Usuario;

  @Column({ name: 'criado_por_id', type: 'uuid' })
  criadoPorId: string;

  @Column({ name: 'codigo_barras', type: 'varchar', length: 100, unique: true })
  codigoBarras: string;

  @Column({ name: 'data_inicio', type: 'timestamp' })
  dataInicio: Date;

  @Column({ name: 'data_fim_prevista', type: 'timestamp', nullable: true })
  dataFimPrevista: Date | null;

  @Column({ name: 'slas_por_setor', type: 'jsonb', nullable: true })
  slasPorSetor: Record<string, number> | null;

  // Sobrescritas de subsetor de corte aplicáveis somente a esta ordem.
  @Column({ name: 'pecas_remanejadas', type: 'jsonb', nullable: true })
  pecasRemanejadas: Record<string, string> | null;

  @Column({ name: 'rota_snapshot', type: 'jsonb', nullable: true })
  rotaSnapshot: OrdemRotaSnapshot | null;

  @Column({ name: 'rota_versao', type: 'integer', nullable: true })
  rotaVersao: number | null;

  @Column({ name: 'data_fim_real', type: 'timestamp', nullable: true })
  dataFimReal: Date | null;

  @Column({ name: 'prioridade_pcp', type: 'varchar', length: 20, default: 'NORMAL' })
  prioridadePcp: string;

  @Column({ type: 'enum', enum: OrdemTesteStatus, default: OrdemTesteStatus.AGUARDANDO_MATERIAL })
  status: OrdemTesteStatus;

  @Column({ name: 'liberado_producao', type: 'boolean', default: false })
  liberadoProducao: boolean;

  // Campo crítico para bifurcação do fluxo (indica se gera Caixa Teste + Lote Principal)
  @Column({ name: 'possui_caixa_teste', type: 'boolean', nullable: true, default: false })
  possuiCaixaTeste: boolean | null;

  // Define se a ordem opera em Fluxo Total (false) ou Fluxo Parcial (true) - TASK-048
  @Column({ name: 'permitir_avanco_parcial', type: 'boolean', default: false })
  permitirAvancoParcial: boolean;

  // Controle de concorrência otimista (Etapa 1.3)
  @VersionColumn({ default: 1 })
  versao: number;

  @Column({ type: 'text', nullable: true })
  observacoes: string | null;

  // Rastreamentos associados às bipagens desta ordem
  @OneToMany(() => Rastreamento, (rastreamento) => rastreamento.ordemTeste)
  rastreamentos: Rastreamento[];

  @OneToMany(() => TicketSetor, (ticket) => ticket.ordemTeste)
  ticketsSetor: TicketSetor[];

  @OneToMany(() => EventoTransferencia, (evento) => evento.ordemTeste)
  eventosTransferencia: EventoTransferencia[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
