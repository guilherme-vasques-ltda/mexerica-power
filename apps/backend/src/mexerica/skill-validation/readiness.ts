import yaml from 'yaml'

export const MAX_SKILL_DESCRIPTION_LENGTH = 100
const FRONTMATTER_BYTES = 64 * 1024
const TOKEN_SPLIT_RE = /[\s()[\]"`',;|&]+/u
const ENV_ASSIGNMENT_RE = /^[A-Za-z_]\w*=(.+)$/u
const PLACEHOLDER_RE = /[<>*?${}…]/u
const TRAILING_PUNCTUATION = new Set(['.', ':', '!', '?'])

export type SkillReadinessWarningCode =
  | 'missing_frontmatter'
  | 'invalid_frontmatter'
  | 'missing_name'
  | 'missing_description'
  | 'name_mismatch'
  | 'description_too_long'
  | 'missing_script'
  | 'unchecked_media'
  | 'overrides_instructions'
  | 'hides_from_user'
  | 'skips_approval'
  | 'remote_instructions'
  | 'runs_remote_code'
  | 'encoded_code'
  | 'sends_credentials'
  | 'erases_files'
  | 'stays_active'
  | 'invisible_characters'
  | 'lookalike_link'
  | 'restricted_licence'

export type SkillReadinessWarning = {
  code: SkillReadinessWarningCode
  message: string
  path?: string
}

export type SkillReadinessOptions = {
  sourcePath?: string
}

type FrontmatterParse =
  | { status: 'missing'; body: string }
  | { status: 'invalid'; body: string }
  | { status: 'ok'; data: Record<string, unknown>; body: string }

function trimTrailing(value: string, shouldTrim: (char: string) => boolean): string {
  let end = value.length

  while (end > 0 && shouldTrim(value.charAt(end - 1))) end -= 1

  return value.slice(0, end)
}

function folderNameFromSourcePath(sourcePath: string | undefined): string | null {
  if (!sourcePath) return null
  const trimmed = trimTrailing(sourcePath.trim(), (char) => char === '/')

  if (!trimmed) return null
  const segment = trimmed.split('/').at(-1)?.trim() ?? ''

  if (!segment || segment === '.' || segment === '..') return null

  return segment
}

function parseFrontmatter(markdown: string): FrontmatterParse {
  const head = markdown.slice(0, FRONTMATTER_BYTES)
  const match = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?=\r?\n|$)/u.exec(head)

  if (!match) return { status: 'missing', body: markdown }
  const nextChar = markdown[match[0].length]

  if (nextChar !== undefined && nextChar !== '\n' && nextChar !== '\r')
    return { status: 'missing', body: markdown }
  const body = markdown.slice(match[0].length)
  const raw = match[1] ?? ''

  if (!raw.trim()) return { status: 'ok', data: {}, body }
  try {
    const parsed: unknown = yaml.parse(raw, { logLevel: 'error' })

    if (parsed == null) return { status: 'ok', data: {}, body }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) return { status: 'invalid', body }

    return { status: 'ok', data: parsed as Record<string, unknown>, body }
  } catch {
    return { status: 'invalid', body }
  }
}

function inspectNameField(
  rawName: unknown,
  folderName: string | null,
): { warning: SkillReadinessWarning | null; declaredName: string | null } {
  if (rawName != null && typeof rawName !== 'string') {
    return {
      warning: { code: 'missing_name', message: 'SKILL.md frontmatter name must be a string.' },
      declaredName: null,
    }
  }
  const name = typeof rawName === 'string' ? rawName.trim() : ''

  if (!name) {
    return {
      warning: { code: 'missing_name', message: 'SKILL.md frontmatter is missing a name.' },
      declaredName: null,
    }
  }
  if (folderName && name !== folderName) {
    return {
      warning: {
        code: 'name_mismatch',
        message: `Frontmatter name "${name}" does not match folder name "${folderName}".`,
      },
      declaredName: name,
    }
  }

  return { warning: null, declaredName: name }
}

function inspectDescriptionField(rawDescription: unknown): SkillReadinessWarning | null {
  if (rawDescription != null && typeof rawDescription !== 'string') {
    return {
      code: 'missing_description',
      message: 'SKILL.md frontmatter description must be a string.',
    }
  }
  const description = typeof rawDescription === 'string' ? rawDescription.trim() : ''

  if (!description) {
    return {
      code: 'missing_description',
      message: 'SKILL.md frontmatter is missing a description.',
    }
  }
  if (description.length > MAX_SKILL_DESCRIPTION_LENGTH) {
    return {
      code: 'description_too_long',
      message: `Description is ${String(description.length)} characters (recommended max ${String(MAX_SKILL_DESCRIPTION_LENGTH)}).`,
    }
  }

  return null
}

function collectFrontmatterWarnings(
  parsed: FrontmatterParse,
  folderName: string | null,
): { warnings: SkillReadinessWarning[]; declaredName: string | null } {
  if (parsed.status === 'missing') {
    return {
      warnings: [
        {
          code: 'missing_frontmatter',
          message: 'SKILL.md is missing YAML frontmatter with name and description.',
        },
      ],
      declaredName: null,
    }
  }
  if (parsed.status === 'invalid') {
    return {
      warnings: [
        {
          code: 'invalid_frontmatter',
          message: 'SKILL.md has invalid YAML frontmatter.',
        },
      ],
      declaredName: null,
    }
  }
  const warnings: SkillReadinessWarning[] = []
  const { warning: nameWarning, declaredName } = inspectNameField(parsed.data.name, folderName)
  const descriptionWarning = inspectDescriptionField(parsed.data.description)

  if (nameWarning) warnings.push(nameWarning)
  if (descriptionWarning) warnings.push(descriptionWarning)

  return { warnings, declaredName }
}

function resolveSkillRelativeScript(cleaned: string, ownNames: ReadonlySet<string>): string | null {
  if (cleaned.startsWith('scripts/')) return cleaned
  if (cleaned.startsWith('./scripts/')) return cleaned.slice(2)
  if (!cleaned.startsWith('skills/')) return null
  const parts = cleaned.split('/')
  const skillName = parts[1]

  if (parts.length < 4 || !skillName || parts[2] !== 'scripts' || !ownNames.has(skillName))
    return null

  return parts.slice(2).join('/')
}

function isExternalPath(token: string): boolean {
  return (
    token.includes('://') ||
    token.startsWith('/') ||
    token.startsWith('~') ||
    token.startsWith('../')
  )
}

function isValidScriptRemainder(remainder: string): boolean {
  if (!remainder || remainder.includes('\\')) return false

  return !remainder.split('/').some((part) => !part || part === '.')
}

function normalizeScriptReference(rawToken: string, ownNames: ReadonlySet<string>): string | null {
  if (!rawToken.includes('scripts/')) return null
  const envMatch = ENV_ASSIGNMENT_RE.exec(rawToken)
  const token = envMatch?.[1] ?? rawToken

  if (isExternalPath(token)) return null
  const withoutFragment = token.split('#')[0] ?? ''

  if (PLACEHOLDER_RE.test(withoutFragment) || withoutFragment.includes('..')) return null
  const cleaned = trimTrailing(withoutFragment, (char) => TRAILING_PUNCTUATION.has(char))
  const relative = resolveSkillRelativeScript(cleaned, ownNames)

  if (!relative || relative.endsWith('/')) return null
  if (!isValidScriptRemainder(relative.slice('scripts/'.length))) return null

  return relative
}

function collectMissingScriptWarnings(
  body: string,
  files: ReadonlyMap<string, Uint8Array>,
  ownNames: ReadonlySet<string>,
): SkillReadinessWarning[] {
  const missing = new Set<string>()

  for (const token of body.split(TOKEN_SPLIT_RE)) {
    const ref = normalizeScriptReference(token, ownNames)

    if (ref && !files.has(ref)) missing.add(ref)
  }

  return [...missing].map((path) => ({
    code: 'missing_script',
    path,
    message: `SKILL.md references "${path}", which is not in the skill package.`,
  }))
}

/** Non-blocking readiness checks for a skill package's frontmatter, description and scripts. */
export function checkSkillReadiness(
  files: ReadonlyMap<string, Uint8Array>,
  options: SkillReadinessOptions = {},
): SkillReadinessWarning[] {
  const skillMdBytes = files.get('SKILL.md')

  if (!skillMdBytes) return []
  let markdown: string

  try {
    markdown = new TextDecoder('utf-8', { fatal: true }).decode(skillMdBytes)
  } catch {
    return []
  }
  const folderName = folderNameFromSourcePath(options.sourcePath)
  const parsed = parseFrontmatter(markdown)
  const { warnings, declaredName } = collectFrontmatterWarnings(parsed, folderName)
  const ownNames = new Set<string>()

  if (folderName) ownNames.add(folderName)
  if (declaredName) ownNames.add(declaredName)

  return [...warnings, ...collectMissingScriptWarnings(parsed.body, files, ownNames)]
}
