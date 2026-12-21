import { z } from 'zod';

export const RequirementLevelSchema = z.enum(['MUST', 'SHOULD', 'MAY']);

export const WaypointSchema = z.object({
  x: z.number().min(0).max(5200),
  y: z.number().min(0).max(3900),
  radius: z.number().min(20).max(200).default(72),
  label: z.string().min(1).max(60),
});

export const ZoneSchema = z.object({
  x: z.number().min(0).max(5200),
  y: z.number().min(0).max(3900),
  w: z.number().min(20).max(1200),
  h: z.number().min(20).max(1200),
});

export const MissionObjectiveSchema = z.object({
  id: z.string().min(1),
  level: RequirementLevelSchema,
  type: z.enum([
    'deliver_waypoint',
    'interact_spot',
    'avoid_damage',
    'avoid_wanted',
    'visit_district',
    'use_vehicle',
    'reach_speed',
    'complete_drift',
    'stunt_jump',
    'spot_courier_pigeon',
    'talk_npc',
    /** Countdown in seconds (`threshold`). MUST: the mission fails at 0 (TTL). SHOULD/MAY: just violated. */
    'time_limit',
    /** Stay at or below `threshold` km/h. MUST: the mission fails if exceeded. SHOULD/MAY: just violated. */
    'speed_cap',
    /** Do not enter the `zone` rectangle (a "451 Unavailable For Legal Reasons" street block). */
    'avoid_zone',
    /** Come back to the exact spot where the draft was started (ICMP echo reply). */
    'return_to_start',
    /** Hold the horn inside the waypoint ring for `threshold` seconds (IETF "hum" for rough consensus). */
    'hum_at_waypoint',
  ]),
  label: z.string().min(1).max(120),
  target: z.string().min(1).optional(),
  threshold: z.number().optional(),
  waypoint: WaypointSchema.optional(),
  zone: ZoneSchema.optional(),
});

export const MissionSpecSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9-]+$/),
  code: z.string().min(1).max(28),
  category: z.enum(['main', 'side']).default('main'),
  repeatable: z.boolean().default(false),
  title: z.string().min(1).max(60),
  concept: z.string().min(1).max(48),
  description: z.string().min(1).max(240),
  objectives: z.array(MissionObjectiveSchema).min(1),
  reward: z.number().int().min(0).max(50000),
  unlocksRfc: z.array(z.number().int().positive()).default([]),
});

export const MissionListSchema = z.array(MissionSpecSchema).min(1);

export type RequirementLevel = z.infer<typeof RequirementLevelSchema>;
export type MissionWaypoint = z.infer<typeof WaypointSchema>;
export type MissionZone = z.infer<typeof ZoneSchema>;
export type MissionObjective = z.infer<typeof MissionObjectiveSchema>;
export type MissionSpec = z.infer<typeof MissionSpecSchema>;
