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
import { ConfigCategoria } from './ConfigCategoria';
import { Planta } from './Planta';

@Entity({ name: 'config_opcoes' })
@Index('uq_config_opcoes_planta_categoria_valor', ['plantaId', 'categoriaId', 'valor'], { unique: true })
@Index('uq_config_opcoes_planta_id_id', ['plantaId', 'id'], { unique: true })
export class ConfigOpcao {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  // Categoria pai desta opção
  @ManyToOne(() => ConfigCategoria, (categoria) => categoria.opcoes, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'categoria_id' })
  categoria: ConfigCategoria;

  @Column({ name: 'categoria_id', type: 'uuid' })
  categoriaId: string;

  @Column({ type: 'varchar', length: 100 })
  valor: string; // Ex: 'URGENTE', 'COURO', 'LECTRA'

  @Column({ type: 'varchar', length: 150 })
  label: string; // Ex: 'Urgente', 'Couro Legítimo', 'Máquina Lectra'

  @Column({ type: 'int' })
  ordem: number;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
