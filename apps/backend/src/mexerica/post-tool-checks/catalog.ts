export const POST_TOOL_RULE_IDS = [
  'file_syntax_json',
  'file_syntax_yaml',
  'skill_frontmatter',
  'placeholder_leak',
  'recurring_error_hint',
] as const

export type PostToolRuleId = (typeof POST_TOOL_RULE_IDS)[number]

export const ERROR_CATEGORIES = [
  'not_found',
  'permission_denied',
  'syntax_error',
  'timeout',
] as const

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number]

export const ERROR_CATEGORY_LITERALS: Record<ErrorCategory, readonly string[]> = {
  timeout: ['timed out', 'timeout', 'etimedout', 'deadline exceeded', 'abort_err'],
  permission_denied: [
    'permission denied',
    'eacces',
    'eperm',
    'forbidden',
    'unauthorized',
    'access denied',
  ],
  not_found: ['enoent', 'not found', 'no such file', 'does not exist', 'cannot find'],
  syntax_error: [
    'syntaxerror',
    'syntax error',
    'unexpected token',
    'parse error',
    'invalid json',
    'invalid yaml',
  ],
}

export const ERROR_RECOVERY_GUIDANCE: Record<ErrorCategory, string> = {
  not_found: 'Verify the exact path or list the directory before retrying.',
  permission_denied: 'Check access scope or ask the user instead of retrying.',
  syntax_error: 'Inspect surrounding lines and validate structure before editing.',
  timeout: 'Narrow the scope or split the step into smaller operations.',
}

export type PostToolRuleCategory = 'syntax' | 'quality' | 'recovery'

export type PostToolRuleCatalogEntry = {
  id: PostToolRuleId
  category: PostToolRuleCategory
  title: string
  description: string
  triggers: readonly string[]
}

// Closed allowlist of declarative, zero-I/O, fail-open built-in rules.
export const POST_TOOL_RULE_CATALOG: readonly PostToolRuleCatalogEntry[] = [
  {
    id: 'file_syntax_json',
    category: 'syntax',
    title: 'JSON syntax check',
    description: 'Validates JSON content after write or edit tools and emits a 1-line syntax hint.',
    triggers: ['write/edit *.json'],
  },
  {
    id: 'file_syntax_yaml',
    category: 'syntax',
    title: 'YAML syntax check',
    description: 'Validates YAML content after write or edit tools with bounded safe parsing.',
    triggers: ['write/edit *.yml', 'write/edit *.yaml'],
  },
  {
    id: 'skill_frontmatter',
    category: 'quality',
    title: 'Skill frontmatter check',
    description:
      'Checks SKILL.md YAML frontmatter for string name and description up to 100 characters.',
    triggers: ['write/edit SKILL.md'],
  },
  {
    id: 'placeholder_leak',
    category: 'quality',
    title: 'Placeholder reminder',
    description: 'Flags obvious unfinished placeholders in written deliverable text files.',
    triggers: ['write/edit *.md', 'write/edit *.txt', 'write/edit *.csv', 'write/edit *.html'],
  },
  {
    id: 'recurring_error_hint',
    category: 'recovery',
    title: 'Recurring error hint',
    description:
      'Tracks repeated error categories and emits a corrective hint once the repeat threshold is met.',
    triggers: ['tool error (not_found, permission_denied, syntax_error, timeout)'],
  },
] as const
