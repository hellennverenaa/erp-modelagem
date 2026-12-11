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
import { Usuario } from './Usuario';
import { Planta } from './Planta';

@Entity({ name: 'anexos' })
@Index('idx_anexos_entidade', ['entidadeTipo', 'entidadeId'])
export class Anexo {
  @PrimaryColumn('uuid')
  id: string;

  @BeforeInsert()
  gerarId() {
    if (!this.id) {
      this.id = uuidv7();
    }
  }

  // Nome do tipo da entidade associada (ex: 'ocorrencias_producao', 'etapas_corte', 'dossies_modelo')
  @Column({ name: 'entidade_tipo', type: 'varchar', length: 100 })
  entidadeTipo: string;

  // ID da entidade associada (chave primária UUID da tabela correspondente)
  @Column({ name: 'entidade_id', type: 'uuid' })
  entidadeId: string;

  @Column({ name: 'nome_arquivo', type: 'varchar', length: 255 })
  nomeArquivo: string;

  @Column({ name: 'caminho_arquivo', type: 'varchar', length: 500 })
  caminhoArquivo: string;

  @Column({ name: 'tipo_mime', type: 'varchar', length: 100 })
  tipoMime: string;

  @Column({ name: 'tamanho_bytes', type: 'int' })
  tamanhoBytes: number;

  // Usuário que realizou o upload do anexo
  @ManyToOne(() => Usuario, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'uploaded_por_id' })
  uploadedPor: Usuario;

  @Column({ name: 'uploaded_por_id', type: 'uuid' })
  uploadedPorId: string;

  // Planta dona do anexo (isolamento direto; nula apenas para legados sem vínculo resolvível)
  @ManyToOne(() => Planta, { nullable: true, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta | null;

  @Column({ name: 'planta_id', type: 'uuid', nullable: true })
  plantaId: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
