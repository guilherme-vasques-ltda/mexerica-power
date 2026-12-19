import { z } from 'zod'

import { ERROR_CATEGORIES, POST_TOOL_RULE_IDS } from './catalog'

import type { ErrorCategory, PostToolRuleId } from './catalog'

export const MAX_CONTENT_BYTES = 262_144
export const MAX_ERROR_TEXT_CHARS = 16_384
export const MAX_HINT_CHARS = 240
export const MAX_ERROR_COUNT = 1_000

const ruleIdSchema = z.enum(POST_TOOL_RULE_IDS)
const errorCountSchema = z.number().int().min(0).max(MAX_ERROR_COUNT)

const priorErrorCountsSchema = z
  .object({
    not_found: errorCountSchema.optional(),
    permission_denied: errorCountSchema.optional(),
    syntax_error: errorCountSchema.optional(),
    timeout: errorCountSchema.optional(),
  })
  .strict()

export const postToolConfigSchema = z
  .object({
    enabledRules: z
      .array(ruleIdSchema)
      .max(POST_TOOL_RULE_IDS.length)
      .refine((rules) => new Set(rules).size === rules.length, 'Duplicate rule IDs are not allowed')
      .default([]),
    repeatThreshold: z.number().int().min(1).max(5).default(2),
    maxHintsPerTurn: z.number().int().min(1).max(5).default(3),
  })
  .strict()

export type PostToolConfig = z.infer<typeof postToolConfigSchema>

export const DEFAULT_POST_TOOL_CONFIG: PostToolConfig = {
  enabledRules: [],
  repeatThreshold: 2,
  maxHintsPerTurn: 3,
}

export const postToolEventSchema = z
  .object({
    toolName: z.string().trim().min(1).max(80),
    path: z.string().max(512).optional(),
    content: z.string().max(MAX_CONTENT_BYTES).optional(),
    errorText: z.string().max(MAX_ERROR_TEXT_CHARS).optional(),
    ok: z.boolean(),
    priorErrorCounts: priorErrorCountsSchema.optional(),
  })
  .strict()

export type PostToolEvent = z.infer<typeof postToolEventSchema>

export type ErrorCounts = Record<ErrorCategory, number>

export function defaultPostToolConfig(): PostToolConfig {
  return {
    enabledRules: [...DEFAULT_POST_TOOL_CONFIG.enabledRules],
    repeatThreshold: DEFAULT_POST_TOOL_CONFIG.repeatThreshold,
    maxHintsPerTurn: DEFAULT_POST_TOOL_CONFIG.maxHintsPerTurn,
  }
}

export function normalizeErrorCounts(input?: Partial<Record<ErrorCategory, number>>): ErrorCounts {
  const counts: ErrorCounts = {
    not_found: 0,
    permission_denied: 0,
    syntax_error: 0,
    timeout: 0,
  }

  if (!input) return counts
  for (const category of ERROR_CATEGORIES) {
    const raw = input[category]

    if (typeof raw === 'number' && Number.isFinite(raw)) {
      counts[category] = Math.min(MAX_ERROR_COUNT, Math.max(0, Math.trunc(raw)))
    }
  }

  return counts
}

export function isAllowedRuleId(value: string): value is PostToolRuleId {
  return (POST_TOOL_RULE_IDS as readonly string[]).includes(value)
}

/** Strips control characters and newlines and clips to a single bounded line. */
export function sanitizeHint(raw: string): string {
  const chars: string[] = []
  let prevSpace = false

  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i)

    if (code === 0x09 || code === 0x0a || code === 0x0d || code === 0x20) {
      if (!prevSpace && chars.length > 0) {
        chars.push(' ')
        prevSpace = true
      }
      continue
    }
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) continue
    chars.push(raw[i] ?? '')
    prevSpace = false
  }

  const singleLine = chars.join('').trim()

  if (singleLine.length <= MAX_HINT_CHARS) return singleLine

  return singleLine.slice(0, MAX_HINT_CHARS).trimEnd()
}
