import { z } from 'zod';

export const AchievementSpecSchema = z.object({
  id: z.string().min(1).regex(/^[a-z0-9-]+$/),
  title: z.string().min(1).max(60),
  description: z.string().min(1).max(140),
  icon: z.string().min(1).max(8),
});

export const AchievementListSchema = z.array(AchievementSpecSchema).min(1);

export type AchievementSpec = z.infer<typeof AchievementSpecSchema>;
