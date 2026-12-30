import { redact, REPORT_PERIODS, WORK_ITEM_TYPES } from '@evdnt/core';
import { z } from 'zod';
import type { GenerateRequest, ItemPatch, ProjectPatch, ReportPatch } from './types';

/** Text typed by hand gets the same redaction as everything else evdnt saves. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => redact(value).text);
const requiredText = (max: number) => text(max).refine((value) => value !== '', 'cannot be empty');
const names = z
  .array(requiredText(100))
  .max(50)
  .transform((list) => [...new Set(list)]);

const isGiven = (patch: object) => Object.values(patch).some((value) => value !== undefined);
const NOTHING = 'Send at least one field to change';

/** Only these fields can be edited; any other one is an error. */
export const itemPatchSchema: z.ZodType<ItemPatch> = z
  .strictObject({
    title: requiredText(300),
    type: z.enum(WORK_ITEM_TYPES),
    problem: text(20_000),
    whatIDid: text(20_000),
    result: text(20_000),
    interviewStory: text(20_000),
    interviewQuestion: text(1000),
    resumeBullet: text(2000),
    tech: names,
    skills: names,
    star: z.boolean(),
    usedInInterview: z.boolean(),
    hidden: z.boolean(),
    projectId: z.uuid(),
  })
  .partial()
  .refine(isGiven, NOTHING);

export const projectPatchSchema: z.ZodType<ProjectPatch> = z
  .strictObject({
    name: requiredText(200),
    client: text(200)
      .transform((value) => value || null)
      .nullable(),
    hidden: z.boolean(),
  })
  .partial()
  .refine(isGiven, NOTHING);

export const reportPatchSchema: z.ZodType<ReportPatch> = z
  .strictObject({
    headline: requiredText(500),
    highlights: z.array(z.strictObject({ itemId: z.uuid(), text: text(2000) })).max(50),
    learned: text(20_000),
    next: text(20_000),
  })
  .partial()
  .refine(isGiven, NOTHING);

const period = z.enum(REPORT_PERIODS);
export const generateSchema: z.ZodType<GenerateRequest> = z.strictObject({
  date: z.iso.date(),
  replaceEdits: z.boolean().optional(),
});
export const periodParams = z.strictObject({ period });

const flag = z.enum(['true', 'false']).transform((value) => value === 'true');
const name = z.string().trim().min(1).max(200);

export const idParams = z.strictObject({ id: z.uuid() });
export const dateParams = z.strictObject({ date: z.iso.date() });
export const daysQuery = z.strictObject({
  month: z
    .string()
    .regex(/^\d{4}-(?:0[1-9]|1[0-2])$/, 'Use a month such as 2026-12')
    .optional(),
  project: z.uuid().optional(),
});
export const itemsQuery = z.strictObject({
  project: z.uuid().optional(),
  tech: name.optional(),
  skill: name.optional(),
  star: flag.optional(),
  hidden: flag.default(false),
});
export const projectsQuery = z.strictObject({ hidden: flag.default(false) });
export const reportsQuery = z.strictObject({ period: period.default('month'), date: z.iso.date().optional() });
export const searchQuery = z.strictObject({ q: name });
export const noQuery = z.strictObject({});
export const statsQuery = z.strictObject({ year: z.string().regex(/^\d{4}$/, 'Use a year such as 2026').optional() });
