import { describe, expect, it } from 'vitest';
import { getMetadataArgsStorage } from 'typeorm';
import { Usuario } from '../../entities/Usuario';
import { sanitizeRastreamentoUsuarios, toUsuarioResumoDTO } from '../usuario-dto';

describe('Segurança Usuario DTO e Metadados TypeORM', () => {
  it('configura select: false na coluna senhaHash da entidade Usuario', () => {
    const columns = getMetadataArgsStorage().columns.filter(
      (c) => c.target === Usuario && c.propertyName === 'senhaHash',
    );
    expect(columns).toHaveLength(1);
    expect(columns[0].options?.select).toBe(false);
  });

  it('toUsuarioResumoDTO retorna apenas id, nomeCompleto e usuario sem vazar senhaHash ou RFID', () => {
    const dto = toUsuarioResumoDTO({
      id: 'usr-1',
      nomeCompleto: 'Operador Teste',
      usuario: 'op.teste',
      senhaHash: '$2b$10$hashsecreto',
      rfid: 'RFID-999',
      codigoCracha: 'CR-999',
      codigoCrachao: 'CR-999',
      codigoBarrasCracha: 'BAR-999',
      email: 'op@teste.com',
    } as any);

    expect(dto).toEqual({
      id: 'usr-1',
      nomeCompleto: 'Operador Teste',
      usuario: 'op.teste',
    });
    expect(dto).not.toHaveProperty('senhaHash');
    expect(dto).not.toHaveProperty('rfid');
    expect(dto).not.toHaveProperty('codigoCracha');
    expect(dto).not.toHaveProperty('codigoCrachao');
    expect(dto).not.toHaveProperty('codigoBarrasCracha');
    expect(dto).not.toHaveProperty('email');
  });

  it('sanitizeRastreamentoUsuarios sanitiza operadorEntrada e operadorSaida', () => {
    const rast = sanitizeRastreamentoUsuarios({
      id: 'rast-1',
      operadorEntrada: {
        id: 'usr-1',
        nomeCompleto: 'Maria',
        usuario: 'maria',
        senhaHash: 'secret',
        rfid: '12345',
      },
      operadorSaida: {
        id: 'usr-2',
        nomeCompleto: 'João',
        usuario: 'joao',
        codigoCracha: 'CR-2',
      },
    });

    expect(rast.operadorEntrada).toEqual({ id: 'usr-1', nomeCompleto: 'Maria', usuario: 'maria' });
    expect(rast.operadorSaida).toEqual({ id: 'usr-2', nomeCompleto: 'João', usuario: 'joao' });
  });
});
