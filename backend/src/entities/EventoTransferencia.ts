import {
  Entity,
  PrimaryColumn,
  BeforeInsert,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { uuidv7 } from 'uuidv7';
import { OrdemTeste } from './OrdemTeste';
import { Planta } from './Planta';
import { Setor } from './Setor';
import { Usuario } from './Usuario';
import { TipoLote } from './enums/tipo-lote.enum';

export enum DeclaracaoTransferencia {
  PARCIAL = 'PARCIAL',
  FINAL   = 'FINAL',
}

@Entity({ name: 'eventos_transferencia' })
@Index('idx_eventos_transferencia_ordem_lote', ['ordemTesteId', 'tipoLote', 'createdAt'])
@Index('idx_eventos_transferencia_origem_destino', ['setorOrigemId', 'setorDestinoId'])
@Index('idx_eventos_transferencia_planta_created_at', ['plantaId', 'createdAt'])
export class EventoTransferencia {
  @PrimaryColumn('uuid')
  id: string;

  @BeforeInsert()
  generateId() {
    if (!this.id) {
      this.id = uuidv7();
    }
  }

  @Column({ name: 'chave_idempotencia', type: 'varchar', length: 100, unique: true })
  chaveIdempotencia: string;

  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  @ManyToOne(() => OrdemTeste, (ordem) => ordem.eventosTransferencia, { nullable: false, onDelete: 'RESTRICT', persistence: false })
  @JoinColumn([
    { name: 'planta_id', referencedColumnName: 'plantaId', foreignKeyConstraintName: 'fk_eventos_planta_ordem' },
    { name: 'ordem_teste_id', referencedColumnName: 'id' },
  ])
  ordemTeste: OrdemTeste;

  @Column({ name: 'ordem_teste_id', type: 'uuid' })
  ordemTesteId: string;

  @Column({ name: 'tipo_lote', type: 'enum', enum: TipoLote, default: TipoLote.LOTE_PRINCIPAL })
  tipoLote: TipoLote;

  @ManyToOne(() => Setor, { nullable: false, onDelete: 'RESTRICT', persistence: false })
  @JoinColumn([
    { name: 'planta_id', referencedColumnName: 'plantaId', foreignKeyConstraintName: 'fk_eventos_planta_origem' },
    { name: 'setor_origem_id', referencedColumnName: 'id' },
  ])
  setorOrigem: Setor;

  @Column({ name: 'setor_origem_id', type: 'uuid' })
  setorOrigemId: string;

  @ManyToOne(() => Setor, { nullable: false, onDelete: 'RESTRICT', persistence: false })
  @JoinColumn([
    { name: 'planta_id', referencedColumnName: 'plantaId', foreignKeyConstraintName: 'fk_eventos_planta_destino' },
    { name: 'setor_destino_id', referencedColumnName: 'id' },
  ])
  setorDestino: Setor;

  @Column({ name: 'setor_destino_id', type: 'uuid' })
  setorDestinoId: string;

  @Column({ type: 'enum', enum: DeclaracaoTransferencia })
  declaracao: DeclaracaoTransferencia;

  @ManyToOne(() => Usuario, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'operador_id' })
  operador: Usuario;

  @Column({ name: 'operador_id', type: 'uuid' })
  operadorId: string;

  @Column({ type: 'text', nullable: true })
  observacao: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
