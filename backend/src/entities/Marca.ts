import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Modelo } from './Modelo';
import { Planta } from './Planta';

@Entity({ name: 'marcas' })
@Index('uq_marcas_planta_id_id', ['plantaId', 'id'], { unique: true })
@Index('idx_marcas_planta_ativo', ['plantaId', 'ativo'])
export class Marca {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  @Column({ type: 'varchar', length: 100 })
  nome: string;

  @Column({ name: 'logo_url', type: 'varchar', length: 255, nullable: true })
  logoUrl: string | null;

  @Column({ name: 'cor_hex', type: 'varchar', length: 7, nullable: true })
  corHex: string | null;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  // Um-para-muitos com os modelos associados a esta marca
  @OneToMany(() => Modelo, (modelo) => modelo.marca)
  modelos: Modelo[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
