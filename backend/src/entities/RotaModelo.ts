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
import { Modelo } from './Modelo';
import { Setor } from './Setor';
import { Planta } from './Planta';

export enum TipoExecucao {
  SEQUENCIAL = 'SEQUENCIAL',
  PARALELO   = 'PARALELO',
}

@Entity({ name: 'rota_modelo' })
@Index('idx_rota_modelo_planta_modelo_versao', ['plantaId', 'modeloId', 'versao'])
@Index('idx_rota_modelo_planta_setor', ['plantaId', 'setorId'])
export class RotaModelo {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Keep planta before composite relations: TypeORM reuses planta_id in their join metadata.
  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  // Modelo associado à rota
  @ManyToOne(() => Modelo, (modelo) => modelo.rotas, {
    nullable: false,
    onDelete: 'CASCADE',
    persistence: false,
  })
  @JoinColumn([
    {
      name: 'planta_id',
      referencedColumnName: 'plantaId',
      foreignKeyConstraintName: 'fk_rota_modelo_planta_modelo',
    },
    { name: 'modelo_id', referencedColumnName: 'id' },
  ])
  modelo: Modelo;

  @Column({ name: 'modelo_id', type: 'uuid' })
  modeloId: string;

  // Setor por onde passa esta etapa da rota
  @ManyToOne(() => Setor, { nullable: false, onDelete: 'RESTRICT', persistence: false })
  @JoinColumn([
    {
      name: 'planta_id',
      referencedColumnName: 'plantaId',
      foreignKeyConstraintName: 'fk_rota_modelo_planta_setor',
    },
    { name: 'setor_id', referencedColumnName: 'id' },
  ])
  setor: Setor;

  @Column({ name: 'setor_id', type: 'uuid' })
  setorId: string;

  @Column({ type: 'int' })
  ordem: number;

  @Column({ name: 'sla_alvo_min', type: 'int', default: 1440 })
  slaAlvoMin: number;

  @Column({ type: 'int', default: 1 })
  versao: number;

  @Column({ type: 'boolean', default: true })
  obrigatorio: boolean;

  @Column({ type: 'enum', enum: TipoExecucao, default: TipoExecucao.SEQUENCIAL })
  tipoExecucao: TipoExecucao;

  @Column({ name: 'bipagem_apenas_saida', type: 'boolean', default: false })
  bipagemApenasSaida: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
