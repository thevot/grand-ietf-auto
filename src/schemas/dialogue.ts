import { z } from 'zod';

export const DialoguesSchema = z.object({
  citizen: z.array(z.string().min(1).max(120)).min(1),
  engineer: z.array(z.string().min(1).max(120)).min(1),
  legacy: z.array(z.string().min(1).max(120)).min(1),
  driverHonk: z.array(z.string().min(1).max(120)).min(1),
  driverHijacked: z.array(z.string().min(1).max(120)).min(1),
  dodge: z.array(z.string().min(1).max(120)).min(1),
  dnsLookups: z.array(z.string().min(1).max(140)).min(1),
  cafe418: z.array(z.string().min(1).max(140)).min(1),
});

export type DialoguesData = z.infer<typeof DialoguesSchema>;
