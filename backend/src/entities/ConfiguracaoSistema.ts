import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  BeforeInsert,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { uuidv7 } from 'uuidv7';
import { Usuario } from './Usuario';
import { ConfiguracaoHistorico } from './ConfiguracaoHistorico';
import { Planta } from './Planta';

export type TipoConfiguracao = 'string' | 'number' | 'boolean' | 'json';
export type EscopoConfiguracao = 'global' | 'planta' | 'setor';

@Entity({ name: 'configuracoes_sistema', schema: 'erp_modelagem' })
@Index('uq_configuracoes_sistema_planta_chave', ['plantaId', 'chave'], { unique: true })
@Index('idx_configuracoes_sistema_planta_categoria', ['plantaId', 'categoria', 'ativo'])
@Index('idx_configuracoes_sistema_escopo', ['escopo', 'escopoId'])
export class ConfiguracaoSistema {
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

  // Chave identificadora única em caixa alta por planta (ex: 'SLA_PADRAO_SETOR_MINUTOS')
  @Column({ type: 'varchar', length: 100 })
  chave: string;

  // Categoria de agrupamento (ex: 'geral', 'producao', 'qualidade', 'sla', 'etiquetas', 'integracoes')
  @Column({ type: 'varchar', length: 100 })
  categoria: string;

  // Tipo primitivo para validação em runtime
  @Column({ type: 'varchar', length: 20, default: 'string' })
  tipo: TipoConfiguracao;

  // Valor persistido em formato JSON nativo (preserva booleanos, números, strings e objetos)
  @Column({ name: 'valor_json', type: 'jsonb' })
  valorJson: any;

  // Escopo de aplicação da regra
  @Column({ type: 'varchar', length: 20, default: 'global' })
  escopo: EscopoConfiguracao;

  // ID do escopo específico (ID da Planta ou ID do Setor), quando escopo !== 'global'
  @Column({ name: 'escopo_id', type: 'uuid', nullable: true })
  escopoId: string | null;

  @Column({ type: 'text' })
  descricao: string;

  // Valor padrão de fábrica (fallback e restauração)
  @Column({ name: 'valor_padrao', type: 'jsonb' })
  valorPadrao: any;

  // JSON Schema opcional para validação estruturada quando tipo === 'json'
  @Column({ name: 'schema_validacao', type: 'jsonb', nullable: true })
  schemaValidacao: Record<string, any> | null;

  // Indica se a configuração pode ser alterada via interface administrativa
  @Column({ type: 'boolean', default: true })
  editavel: boolean;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  // Versão incremental para controle de concorrência e auditoria
  @Column({ type: 'int', default: 1 })
  versao: number;

  @Column({ name: 'atualizado_por_id', type: 'uuid', nullable: true })
  atualizadoPorId: string | null;

  @ManyToOne(() => Usuario, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'atualizado_por_id' })
  atualizadoPor: Usuario | null;

  @OneToMany(() => ConfiguracaoHistorico, (historico) => historico.configuracao)
  historicos: ConfiguracaoHistorico[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
