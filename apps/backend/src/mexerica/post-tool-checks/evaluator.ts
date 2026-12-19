import { parse as parseYaml } from 'yaml'

import { ERROR_CATEGORY_LITERALS, ERROR_RECOVERY_GUIDANCE, POST_TOOL_RULE_IDS } from './catalog'
import { MAX_CONTENT_BYTES, normalizeErrorCounts, sanitizeHint } from './policy'

import type { ErrorCategory, PostToolRuleId } from './catalog'
import type { ErrorCounts, PostToolConfig, PostToolEvent } from './policy'

export type PostToolHintSeverity = 'hint' | 'warning'

export type PostToolHint = {
  ruleId: PostToolRuleId
  severity: PostToolHintSeverity
  message: string
  category?: ErrorCategory
  repeatCount?: number
}

export type PostToolEvaluationResult = {
  hints: PostToolHint[]
  nextErrorCounts: ErrorCounts
}

const MAX_YAML_LINES = 4_000
const MAX_YAML_NESTING = 64
const MAX_YAML_ALIAS_COUNT = 25
const MAX_FRONTMATTER_LINES = 200
const MAX_SKILL_DESCRIPTION_CHARS = 100

const WRITE_TOOL_TOKENS = ['write', 'edit', 'create', 'patch', 'replace', 'save', 'update'] as const
const DELIVERABLE_EXTENSIONS = ['.md', '.txt', '.csv', '.html'] as const
const PLACEHOLDER_EXACT_MARKERS = ['TODO:', 'FIXME:', '[INSERT '] as const
const PLACEHOLDER_LOWER_MARKERS = ['{{placeholder}}'] as const
const ERROR_CHECK_ORDER: readonly ErrorCategory[] = [
  'timeout',
  'permission_denied',
  'not_found',
  'syntax_error',
]

function fileBasename(filePath: string): string {
  const normalized = filePath.replaceAll('\\', '/')
  const idx = normalized.lastIndexOf('/')

  return idx === -1 ? normalized : normalized.slice(idx + 1)
}

function isWriteEvent(event: PostToolEvent): boolean {
  if (!event.ok || typeof event.path !== 'string' || typeof event.content !== 'string') {
    return false
  }
  const lowerTool = event.toolName.toLowerCase()

  return WRITE_TOOL_TOKENS.some((token) => lowerTool.includes(token))
}

function exceedsYamlSafetyBounds(content: string): boolean {
  let lines = 1
  let depth = 0

  for (const ch of content) {
    if (ch === '\n') {
      lines += 1
      if (lines > MAX_YAML_LINES) return true
    } else if (ch === '[' || ch === '{') {
      depth += 1
      if (depth > MAX_YAML_NESTING) return true
    } else if ((ch === ']' || ch === '}') && depth > 0) {
      depth -= 1
    }
  }

  return false
}

function errorMessageOf(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'malformed syntax'
}

function checkJsonSyntax(filePath: string, content: string): PostToolHint | null {
  if (!filePath.toLowerCase().endsWith('.json')) return null
  try {
    JSON.parse(content)

    return null
  } catch (error: unknown) {
    return {
      ruleId: 'file_syntax_json',
      severity: 'warning',
      message: sanitizeHint(`Invalid JSON in ${fileBasename(filePath)}: ${errorMessageOf(error)}`),
    }
  }
}

function checkYamlSyntax(filePath: string, content: string): PostToolHint | null {
  const lower = filePath.toLowerCase()

  if (!lower.endsWith('.yml') && !lower.endsWith('.yaml')) return null
  if (exceedsYamlSafetyBounds(content)) return null
  try {
    parseYaml(content, { logLevel: 'error', maxAliasCount: MAX_YAML_ALIAS_COUNT })

    return null
  } catch (error: unknown) {
    return {
      ruleId: 'file_syntax_yaml',
      severity: 'warning',
      message: sanitizeHint(`Invalid YAML in ${fileBasename(filePath)}: ${errorMessageOf(error)}`),
    }
  }
}

function extractFrontmatter(
  content: string,
): { ok: true; body: string } | { ok: false; hint: string } {
  const normalized = content.replaceAll('\r\n', '\n')

  if (!normalized.startsWith('---\n')) {
    return { ok: false, hint: 'SKILL.md is missing YAML frontmatter with name and description.' }
  }
  const lines = normalized.split('\n')
  const limit = Math.min(lines.length, MAX_FRONTMATTER_LINES + 1)

  for (let i = 1; i < limit; i += 1) {
    if (lines[i] === '---') return { ok: true, body: lines.slice(1, i).join('\n') }
  }

  return { ok: false, hint: 'SKILL.md frontmatter is missing a closing --- delimiter.' }
}

function validateSkillFrontmatterFields(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'SKILL.md frontmatter must be a YAML mapping with string name and description.'
  }
  const record = parsed as Record<string, unknown>

  if (typeof record.name !== 'string' || record.name.trim().length === 0) {
    return 'SKILL.md frontmatter requires a non-empty string "name".'
  }
  if (typeof record.description !== 'string' || record.description.trim().length === 0) {
    return 'SKILL.md frontmatter requires a non-empty string "description".'
  }
  if (record.description.trim().length > MAX_SKILL_DESCRIPTION_CHARS) {
    return 'SKILL.md frontmatter "description" must be 100 characters or fewer.'
  }

  return null
}

function checkSkillFrontmatter(filePath: string, content: string): PostToolHint | null {
  if (fileBasename(filePath) !== 'SKILL.md') return null
  const extracted = extractFrontmatter(content)

  if (!extracted.ok) {
    return { ruleId: 'skill_frontmatter', severity: 'hint', message: sanitizeHint(extracted.hint) }
  }
  if (exceedsYamlSafetyBounds(extracted.body)) return null
  try {
    const parsed: unknown = parseYaml(extracted.body, {
      logLevel: 'error',
      maxAliasCount: MAX_YAML_ALIAS_COUNT,
    })
    const issue = validateSkillFrontmatterFields(parsed)

    return issue
      ? { ruleId: 'skill_frontmatter', severity: 'hint', message: sanitizeHint(issue) }
      : null
  } catch {
    return {
      ruleId: 'skill_frontmatter',
      severity: 'hint',
      message: sanitizeHint('SKILL.md frontmatter contains invalid YAML.'),
    }
  }
}

function checkPlaceholderLeak(filePath: string, content: string): PostToolHint | null {
  const lowerPath = filePath.toLowerCase()

  if (!DELIVERABLE_EXTENSIONS.some((ext) => lowerPath.endsWith(ext))) return null
  const lowerContent = content.toLowerCase()
  const found = [
    ...PLACEHOLDER_EXACT_MARKERS.filter((marker) => content.includes(marker)),
    ...PLACEHOLDER_LOWER_MARKERS.filter((marker) => lowerContent.includes(marker)),
  ]

  if (found.length === 0) return null

  return {
    ruleId: 'placeholder_leak',
    severity: 'hint',
    message: sanitizeHint(
      `Possible placeholder in ${fileBasename(filePath)} (${found.join(', ')}). Replace or remove before finishing.`,
    ),
  }
}

export function classifyErrorText(errorText: string): ErrorCategory | null {
  const lower = errorText.toLowerCase()

  return (
    ERROR_CHECK_ORDER.find((category) =>
      ERROR_CATEGORY_LITERALS[category].some((lit) => lower.includes(lit)),
    ) ?? null
  )
}

function checkRecurringError(
  event: PostToolEvent,
  nextErrorCounts: ErrorCounts,
  repeatThreshold: number,
): PostToolHint | null {
  if (event.ok || typeof event.errorText !== 'string' || event.errorText.trim().length === 0) {
    return null
  }
  const category = classifyErrorText(event.errorText)

  if (!category) return null
  const count = Math.min(1_000, nextErrorCounts[category] + 1)

  nextErrorCounts[category] = count
  if (count < repeatThreshold) return null

  return {
    ruleId: 'recurring_error_hint',
    severity: 'hint',
    category,
    repeatCount: count,
    message: sanitizeHint(
      `Repeated ${category} errors (${String(count)}x). ${ERROR_RECOVERY_GUIDANCE[category]}`,
    ),
  }
}

function runContentRule(
  ruleId: PostToolRuleId,
  filePath: string,
  content: string,
): PostToolHint | null {
  if (ruleId === 'file_syntax_json') return checkJsonSyntax(filePath, content)
  if (ruleId === 'file_syntax_yaml') return checkYamlSyntax(filePath, content)
  if (ruleId === 'skill_frontmatter') return checkSkillFrontmatter(filePath, content)
  if (ruleId === 'placeholder_leak') return checkPlaceholderLeak(filePath, content)

  return null
}

/** Pure, fail-open evaluator for built-in declarative post-tool checks. */
export function evaluatePostToolEvent(
  event: PostToolEvent,
  config: PostToolConfig,
): PostToolEvaluationResult {
  const nextErrorCounts = normalizeErrorCounts(event.priorErrorCounts)
  const enabled = new Set(config.enabledRules)

  if (enabled.size === 0) return { hints: [], nextErrorCounts }

  const maxHints = Math.min(5, Math.max(1, Math.trunc(config.maxHintsPerTurn)))
  const threshold = Math.min(5, Math.max(1, Math.trunc(config.repeatThreshold)))
  const canRunContent =
    isWriteEvent(event) &&
    typeof event.content === 'string' &&
    Buffer.byteLength(event.content, 'utf8') <= MAX_CONTENT_BYTES
  const hints: PostToolHint[] = []

  for (const ruleId of POST_TOOL_RULE_IDS) {
    if (!enabled.has(ruleId)) continue
    if (hints.length >= maxHints) break

    try {
      let hint: PostToolHint | null = null

      if (ruleId === 'recurring_error_hint') {
        hint = checkRecurringError(event, nextErrorCounts, threshold)
      } else if (
        canRunContent &&
        typeof event.path === 'string' &&
        typeof event.content === 'string'
      ) {
        hint = runContentRule(ruleId, event.path, event.content)
      }
      if (hint && hint.message.length > 0) hints.push(hint)
    } catch {
      // Fail-open: skip any unexpectedly failing rule without disrupting the turn.
    }
  }

  return { hints, nextErrorCounts }
}
