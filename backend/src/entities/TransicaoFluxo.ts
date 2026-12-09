import {
  Entity,
  PrimaryColumn,
  BeforeInsert,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { uuidv7 } from 'uuidv7';
import { Planta } from './Planta';

@Entity({ name: 'transicoes_fluxo' })
@Index('idx_transicoes_fluxo_planta_origem_destino', ['plantaId', 'statusOrigem', 'statusDestino'])
@Index('idx_transicoes_origem_destino', ['statusOrigem', 'statusDestino'])
@Index('idx_transicoes_acao', ['acaoNecessaria'])
export class TransicaoFluxo {
  @PrimaryColumn('uuid')
  id: string;

  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  @BeforeInsert()
  generateId() {
    if (!this.id) {
      this.id = uuidv7();
    }
  }

  @Column({ name: 'status_origem', type: 'varchar', length: 50 })
  statusOrigem: string;

  @Column({ name: 'status_destino', type: 'varchar', length: 50 })
  statusDestino: string;

  @Column({ name: 'acao_necessaria', type: 'varchar', length: 100 })
  acaoNecessaria: string;

  @Column({ name: 'permissao_necessaria', type: 'varchar', length: 100, nullable: true })
  permissaoNecessaria: string | null;

  @Column({ name: 'exige_checklist', type: 'boolean', default: false })
  exigeChecklist: boolean;

  @Column({ name: 'bloqueia_se_divergencia', type: 'boolean', default: false })
  bloqueiaSeDivergencia: boolean;

  @Column({ name: 'setor_tipo', type: 'varchar', length: 50, nullable: true })
  setorTipo: string | null;

  @Column({ type: 'text', nullable: true })
  descricao: string | null;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  @Column({ type: 'int', default: 0 })
  ordem: number;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
