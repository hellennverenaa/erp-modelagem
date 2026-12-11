import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { randomBytes } from 'crypto';
import { uuidv7 } from 'uuidv7';
import { OrdemTeste } from './OrdemTeste';
import { TipoLote } from './enums/tipo-lote.enum';
import { Setor } from './Setor';

@Entity({ name: 'tickets_setor' })
@Unique('uq_tickets_setor_ordem_setor_tipo_lote', ['ordemTesteId', 'setorId', 'tipoLote'])
@Unique('uq_tickets_setor_codigo_barras', ['codigoBarras'])
@Index('idx_tickets_setor_ordem_etapa', ['ordemTesteId', 'ordemEtapa'])
@Index('idx_tickets_setor_codigo_setor', ['codigoBarras', 'setorId'])
export class TicketSetor {
  @PrimaryColumn('uuid')
  id: string;

  @Column({ name: 'codigo_barras', type: 'varchar', length: 64 })
  codigoBarras: string;

  @ManyToOne(() => OrdemTeste, (ordemTeste) => ordemTeste.ticketsSetor, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ordem_teste_id' })
  ordemTeste: OrdemTeste;

  @Column({ name: 'ordem_teste_id', type: 'uuid' })
  ordemTesteId: string;

  @ManyToOne(() => Setor, { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'setor_id' })
  setor: Setor;

  @Column({ name: 'setor_id', type: 'uuid' })
  setorId: string;

  @Column({ name: 'tipo_lote', type: 'enum', enum: TipoLote, default: TipoLote.LOTE_PRINCIPAL })
  tipoLote: TipoLote;

  @Column({ name: 'rota_versao', type: 'integer' })
  rotaVersao: number;

  @Column({ name: 'ordem_etapa', type: 'integer' })
  ordemEtapa: number;

  @Column({ name: 'setor_nome_snapshot', type: 'varchar', length: 150 })
  setorNomeSnapshot: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  static criarCodigoBarras(
    id = uuidv7(),
    tipoLote: TipoLote = TipoLote.LOTE_PRINCIPAL,
    contexto?: { ordemCodigoBarras?: string | null; ordemEtapa?: number | null },
  ): { id: string; codigoBarras: string } {
    const fluxo = tipoLote === TipoLote.CAIXA_TESTE ? 'CX' : 'LP';
    const idLimpo = id.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const ordemLimpa = String(contexto?.ordemCodigoBarras || '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase();
    const ordemCurta = (ordemLimpa.slice(-6) || idLimpo.slice(0, 6)).padStart(6, '0').slice(-6);
    const etapa =
      typeof contexto?.ordemEtapa === 'number' &&
      Number.isFinite(contexto.ordemEtapa) &&
      contexto.ordemEtapa >= 0
        ? String(Math.trunc(contexto.ordemEtapa))
        : '0';
    const sufixo = randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(3, '0').slice(-3);
    return { id, codigoBarras: `${fluxo}-${ordemCurta}-E${etapa}-${sufixo}` };
  }

  static isCodigoLegadoOuLongo(codigoBarras?: string | null): boolean {
    const normalizado = String(codigoBarras || '').trim().toUpperCase();
    if (!normalizado || normalizado.startsWith('TKT-') || normalizado.length > 24) {
      return true;
    }
    return !/^(LP|CX)-[A-Z0-9]{1,8}-E?\d{1,3}-[A-Z0-9]{3,4}$/.test(normalizado);
  }
}
