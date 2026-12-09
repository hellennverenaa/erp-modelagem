import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { Modelo } from './Modelo';
import { Rastreamento } from './Rastreamento';
import { ConfigOpcao } from './ConfigOpcao';
import { CatalogoPeca } from './CatalogoPeca';
import { Planta } from './Planta';

@Entity({ name: 'pecas' })
@Index('uq_pecas_planta_codigo_barras', ['plantaId', 'codigoBarras'], { unique: true })
@Index('idx_pecas_planta_modelo', ['plantaId', 'modeloId'])
export class Peca {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Planta, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  // Modelo do qual esta peça faz parte
  @ManyToOne(() => Modelo, (modelo) => modelo.pecas, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'modelo_id' })
  modelo: Modelo;

  @Column({ name: 'modelo_id', type: 'uuid' })
  modeloId: string;

  @Column({ name: 'catalogo_peca_id', type: 'uuid', nullable: true })
  catalogoPecaId: string | null;

  @ManyToOne(() => CatalogoPeca, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'catalogo_peca_id' })
  catalogoPeca: CatalogoPeca | null;

  @Column({ type: 'varchar', length: 150 })
  nome: string;

  @Column({ name: 'codigo_barras', type: 'varchar', length: 100, nullable: true })
  codigoBarras: string | null;

  @Column({ type: 'text', nullable: true })
  descricao: string | null;

  // Referência dinâmica a config_opcoes (categoria 'subsetor_corte')
  // Determina para qual subsetor de máquina a peça vai na etapa de distribuição do corte.
  @Column({ name: 'setor_corte_opcao_id', type: 'uuid', nullable: true })
  setorCorteOpcaoId: string | null;

  @ManyToOne(() => ConfigOpcao, { nullable: true })
  @JoinColumn({ name: 'setor_corte_opcao_id' })
  setorCorteOpcao: ConfigOpcao | null;

  // Rastreamentos associados às bipagens individuais desta peça
  @OneToMany(() => Rastreamento, (rastreamento) => rastreamento.peca)
  rastreamentos: Rastreamento[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
