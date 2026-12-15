import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Setor } from './Setor';
import { Planta } from './Planta';

@Index('uq_estacoes_trabalho_planta_id_id', ['plantaId', 'id'], { unique: true })
@Entity({ name: 'estacoes_trabalho' })
@Index('uq_estacoes_trabalho_planta_codigo', ['plantaId', 'codigo'], { unique: true })
@Index('idx_estacoes_trabalho_planta_setor', ['plantaId', 'setorId'])
export class EstacaoTrabalho {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  // Setor ao qual esta estação de trabalho / máquina pertence
  @ManyToOne(() => Setor, (setor) => setor.estacoesTrabalho, {
    nullable: false,
    onDelete: 'RESTRICT',
    persistence: false,
  })
  @JoinColumn([
    {
      name: 'planta_id',
      referencedColumnName: 'plantaId',
      foreignKeyConstraintName: 'fk_estacoes_trabalho_planta_setor',
    },
    { name: 'setor_id', referencedColumnName: 'id' },
  ])
  setor: Setor;

  @Column({ name: 'setor_id', type: 'uuid' })
  setorId: string;

  @Column({ type: 'varchar', length: 50 })
  codigo: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  descricao: string | null;

  @Column({ name: 'tipo_equipamento', type: 'varchar', length: 100, nullable: true })
  tipoEquipamento: string | null;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
