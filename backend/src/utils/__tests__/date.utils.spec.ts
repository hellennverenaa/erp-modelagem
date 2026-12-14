import { describe, it, expect } from 'vitest';
import { parseDateOnly } from '../date.utils';

describe('date.utils - Normalização de Datas e Timezones (TASK-019)', () => {
  describe('parseDateOnly', () => {
    it('deve normalizar data de calendário YYYY-MM-DD para meio-dia UTC sem recuar dia', () => {
      const result = parseDateOnly('2026-10-25');
      expect(result).not.toBeNull();
      expect(result?.toISOString()).toBe('2026-10-25T12:00:00.000Z');
      expect(result?.getUTCDate()).toBe(25);
      expect(result?.getUTCMonth()).toBe(9); // 0-indexed (9 = Outubro)
      expect(result?.getUTCFullYear()).toBe(2026);
    });

    it('deve aceitar objeto Date existente', () => {
      const input = new Date('2026-12-01T15:30:00.000Z');
      const result = parseDateOnly(input);
      expect(result).toEqual(input);
    });

    it('deve retornar null para valores nulos, vazios ou inválidos', () => {
      expect(parseDateOnly(null)).toBeNull();
      expect(parseDateOnly(undefined)).toBeNull();
      expect(parseDateOnly('')).toBeNull();
      expect(parseDateOnly('data-invalida')).toBeNull();
    });
  });

});
