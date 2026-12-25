/**
 * Pricing of the [Y] roadside repair: pay according to the damage or, without the money, get a free
 * patch that is just enough to limp to the 503 Garage, so an empty pocket never strands the player.
 */
export const REPAIR_MIN_COST = 10;
export const REPAIR_MAX_COST = 60;
export const REPAIR_PATCH_RATIO = 0.3;

export type RepairQuote =
  /** Nothing to fix. */
  | { kind: 'intact' }
  /** A full repair, for money. */
  | { kind: 'paid'; cost: number; integrity: number }
  /** Too little money: the chassis goes back up to 30% for free. */
  | { kind: 'patch'; integrity: number }
  /** Too little money, and the chassis is already above what a free patch gives. */
  | { kind: 'unaffordable'; cost: number };

export function quoteRepair(integrity: number, maxIntegrity: number, money: number): RepairQuote {
  const current = Math.max(0, Math.min(integrity, maxIntegrity));
  if (current >= maxIntegrity) return { kind: 'intact' };

  const damage = 1 - current / maxIntegrity;
  const cost = Math.round(REPAIR_MIN_COST + (REPAIR_MAX_COST - REPAIR_MIN_COST) * damage);
  if (money >= cost) return { kind: 'paid', cost, integrity: maxIntegrity };

  const patched = Math.ceil(maxIntegrity * REPAIR_PATCH_RATIO);
  return current < patched ? { kind: 'patch', integrity: patched } : { kind: 'unaffordable', cost };
}
