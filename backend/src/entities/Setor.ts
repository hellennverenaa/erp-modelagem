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
import { Planta } from './Planta';
import { ConfigOpcao } from './ConfigOpcao';
import { EstacaoTrabalho } from './EstacaoTrabalho';
import { Usuario } from './Usuario';
import { PerfilPermissao } from './PerfilPermissao';

@Entity({ name: 'setores' })
@Index('uq_setores_planta_id_id', ['plantaId', 'id'], { unique: true })
@Index('idx_setores_planta_tipo_opcao', ['plantaId', 'tipoOpcaoId'])
export class Setor {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Associação com a Planta correspondente
  @ManyToOne(() => Planta, (planta) => planta.setores, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planta_id' })
  planta: Planta;

  @Column({ name: 'planta_id', type: 'uuid' })
  plantaId: string;

  @Column({ type: 'varchar', length: 100 })
  nome: string;

  // Referência dinâmica para config_opcoes (categoria 'setor_tipo').
  // Evita que a relação propague planta_id; a escrita usa os campos escalares e a FK composta.
  @ManyToOne(() => ConfigOpcao, { nullable: false, onDelete: 'RESTRICT', persistence: false })
  @JoinColumn([
    {
      name: 'planta_id',
      referencedColumnName: 'plantaId',
      foreignKeyConstraintName: 'fk_setores_planta_tipo_opcao',
    },
    { name: 'tipo_opcao_id', referencedColumnName: 'id' },
  ])
  tipoOpcao: ConfigOpcao;

  @Column({ name: 'tipo_opcao_id', type: 'uuid' })
  tipoOpcaoId: string;

  @Column({ name: 'ordem_fluxo', type: 'int' })
  ordemFluxo: number;

  @Column({ name: 'is_condicional', type: 'boolean', default: false })
  isCondicional: boolean;

  @Column({ name: 'sla_padrao_min', type: 'int', default: 1440 })
  slaPadraoMin: number;

  @Column({ type: 'boolean', default: true })
  ativo: boolean;

  // Máquinas ou estações de trabalho contidas neste setor
  @OneToMany(() => EstacaoTrabalho, (estacao) => estacao.setor)
  estacoesTrabalho: EstacaoTrabalho[];

  // Operadores ou supervisores alocados especificamente neste setor
  @OneToMany(() => Usuario, (usuario) => usuario.setor)
  usuarios: Usuario[];

  // Permissões associadas dinamicamente a este setor para o controle de RBAC
  @OneToMany(() => PerfilPermissao, (perfilPermissao) => perfilPermissao.setor)
  perfilPermissoes: PerfilPermissao[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
