import { describe, expect, it } from 'vitest';
import { assertDemoSeedAllowed, assertNoExistingDemoOrders } from '../seed';

describe('seed demonstrativo', () => {
  it('exige ambiente de desenvolvimento e opt-in explícito', () => {
    expect(() =>
      assertDemoSeedAllowed({ NODE_ENV: 'development', ERP_ALLOW_DEMO_SEED: 'true' }),
    ).not.toThrow();
    expect(() =>
      assertDemoSeedAllowed({ NODE_ENV: 'development', ERP_ALLOW_DEMO_SEED: undefined }),
    ).toThrow(/ERP_ALLOW_DEMO_SEED=true/);
  });

  it('bloqueia produção mesmo com opt-in', () => {
    expect(() =>
      assertDemoSeedAllowed({ NODE_ENV: 'production', ERP_ALLOW_DEMO_SEED: 'true' }),
    ).toThrow(/NODE_ENV=development/);
  });

  it('bloqueia quando NODE_ENV não está definido', () => {
    expect(() =>
      assertDemoSeedAllowed({ NODE_ENV: undefined, ERP_ALLOW_DEMO_SEED: 'true' }),
    ).toThrow(/NODE_ENV=development/);
  });

  it('interrompe antes de gravar quando já existe uma ordem com código reservado ao seed', () => {
    expect(() => assertNoExistingDemoOrders([])).not.toThrow();
    expect(() => assertNoExistingDemoOrders(['OT-20261001-001'])).toThrow(
      /origem demo não pode ser comprovada/,
    );
  });
});
