import { z } from 'zod';

export const RfcCategorySchema = z.enum([
  'Internet Standard',
  'Proposed Standard',
  'BCP',
  'Informational',
  'Experimental',
  'April 1st Humor',
]);

export const RfcEntrySchema = z.object({
  number: z.number().int().positive(),
  title: z.string().min(1).max(80),
  category: RfcCategorySchema,
  year: z.number().int().min(1969).max(2100),
  shortSummary: z.string().min(1).max(220),
  inGameConnection: z.string().min(1).max(220),
  technicalNote: z.string().min(1).max(360),
  url: z
    .string()
    .url()
    .refine((value) => value.startsWith('https://www.rfc-editor.org/'), {
      message: 'RFC URL must point to https://www.rfc-editor.org/',
    }),
});

export type RfcEntry = z.infer<typeof RfcEntrySchema>;
