import { describe, expect, it } from 'vitest';
import {
  quoteRepair,
  REPAIR_MAX_COST,
  REPAIR_MIN_COST,
  REPAIR_PATCH_RATIO,
} from '../src/systems/RepairSystem';

describe('roadside repair pricing', () => {
  it('has nothing to sell for an intact car', () => {
    expect(quoteRepair(200, 200, 500)).toEqual({ kind: 'intact' });
    expect(quoteRepair(250, 200, 0)).toEqual({ kind: 'intact' });
  });

  it('charges between the minimum and the maximum, according to the damage', () => {
    expect(quoteRepair(199, 200, 500)).toEqual({ kind: 'paid', cost: REPAIR_MIN_COST, integrity: 200 });
    expect(quoteRepair(100, 200, 500)).toEqual({ kind: 'paid', cost: 35, integrity: 200 });
    expect(quoteRepair(0, 200, 500)).toEqual({ kind: 'paid', cost: REPAIR_MAX_COST, integrity: 200 });
    expect(quoteRepair(-10, 200, 500)).toEqual({ kind: 'paid', cost: REPAIR_MAX_COST, integrity: 200 });
  });

  it('sells the repair to whoever has exactly the price', () => {
    expect(quoteRepair(0, 200, REPAIR_MAX_COST).kind).toBe('paid');
    expect(quoteRepair(0, 200, REPAIR_MAX_COST - 1).kind).toBe('patch');
  });

  it('patches a badly damaged car for free when the money is not enough', () => {
    const patched = Math.ceil(135 * REPAIR_PATCH_RATIO);
    expect(quoteRepair(0, 135, 0)).toEqual({ kind: 'patch', integrity: patched });
    expect(quoteRepair(patched - 1, 135, 0)).toEqual({ kind: 'patch', integrity: patched });
  });

  it('gives no free patch to a car that is already above it', () => {
    expect(quoteRepair(100, 200, 0)).toEqual({ kind: 'unaffordable', cost: 35 });
    expect(quoteRepair(60, 200, 0)).toEqual({ kind: 'unaffordable', cost: 45 });
  });
});
