import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  BeforeInsert,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { uuidv7 } from 'uuidv7';
import { ConfiguracaoSistema } from './ConfiguracaoSistema';
import { Usuario } from './Usuario';

@Entity({ name: 'configuracao_historico', schema: 'erp_modelagem' })
@Index('idx_configuracao_historico_config_created', ['configuracaoId', 'createdAt'])
export class ConfiguracaoHistorico {
  @PrimaryColumn('uuid')
  id: string;

  @BeforeInsert()
  generateId() {
    if (!this.id) {
      this.id = uuidv7();
    }
  }

  @Column({ name: 'configuracao_id', type: 'uuid' })
  configuracaoId: string;

  @ManyToOne(() => ConfiguracaoSistema, (config) => config.historicos, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'configuracao_id' })
  configuracao: ConfiguracaoSistema;

  @Column({ name: 'valor_anterior', type: 'jsonb' })
  valorAnterior: any;

  @Column({ name: 'valor_novo', type: 'jsonb' })
  valorNovo: any;

  @Column({ name: 'usuario_id', type: 'uuid', nullable: true })
  usuarioId: string | null;

  @ManyToOne(() => Usuario, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'usuario_id' })
  usuario: Usuario | null;

  @Column({ name: 'usuario_nome', type: 'varchar', length: 150 })
  usuarioNome: string;

  @Column({ type: 'text', nullable: true })
  justificativa: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
