import { z } from 'zod';

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Expected 6-digit hex color like #4a90d9');

export const VehicleSpecSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9-]+$/),
  name: z.string().min(1).max(40),
  protocolTag: z.string().min(1).max(32),
  description: z.string().min(1).max(160),
  rfcId: z.number().int().positive(),
  /** Forward top speed in Matter velocity units (1 unit ~ 14 km/h display) */
  maxSpeed: z.number().min(3).max(20),
  reverseSpeed: z.number().min(1.5).max(8),
  /** Forward acceleration per 60Hz tick */
  acceleration: z.number().min(0.05).max(1.2),
  brakeForce: z.number().min(0.05).max(1.5),
  /** Radians per 60Hz tick at optimal cornering speed */
  turnRate: z.number().min(0.02).max(0.14),
  /** Lateral velocity retained per tick during normal driving (lower = grippier) */
  normalGrip: z.number().min(0.55).max(0.95),
  /** Lateral velocity retained per tick while handbrake drifting (higher = wider slide) */
  driftGrip: z.number().min(0.85).max(0.99),
  /** Base synth engine pitch multiplier for distinct acoustic feel */
  enginePitch: z.number().min(0.5).max(2.0).default(1.0),
  mass: z.number().min(0.6).max(8),
  maxIntegrity: z.number().int().min(50).max(400),
  width: z.number().int().min(18).max(48),
  height: z.number().int().min(28).max(76),
  bodyColor: HexColorSchema,
  accentColor: HexColorSchema,
  style: z.enum(['sedan', 'buggy', 'coupe', 'van']),
});

export type VehicleSpec = z.infer<typeof VehicleSpecSchema>;

export const VehicleListSchema = z.array(VehicleSpecSchema).min(1);
