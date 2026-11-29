import { z } from 'zod';

/**
 * A SaaS plan's code: upper-case letters, digits and underscores, starting with a letter (e.g. STARTER, SCHOOL_2027).
 * Plans are added by the platform (owner decision 2026-11-29), so this is no longer a fixed list. Same rule as the
 * `saas_plans_code_format` check in the database.
 */
export const SAAS_PLAN_CODE_PATTERN = /^[A-Z][A-Z0-9_]{1,31}$/;

export const SaaSPlanCodeSchema = z.string().trim().toUpperCase().regex(SAAS_PLAN_CODE_PATTERN);

export type SaaSPlanCode = z.infer<typeof SaaSPlanCodeSchema>;
