export const PLAN_PROGRAMS = [
  'claude-code',
  'codex',
  'opencode',
  'antigravity',
  'grok',
  'dsh',
  'cursor',
  'hermes',
] as const

export type PlanProgram = (typeof PLAN_PROGRAMS)[number]
