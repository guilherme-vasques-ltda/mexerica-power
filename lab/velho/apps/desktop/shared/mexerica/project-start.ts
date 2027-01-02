export type StartErrorKind = 'auth' | 'exists' | 'network' | 'cancelled' | 'unknown'
export type StartResult = {
  fullName: string | null
  branch: 'main'
  error?: { kind: StartErrorKind }
}
export type LocalRepo = { name: string; branch: string | null }
export type PublishResult = { fullName: string; branch: string }

const REPO_NAME = /^[A-Za-z0-9._-]{1,100}$/
const START_ERRORS = new Set<StartErrorKind>(['auth', 'exists', 'network', 'cancelled', 'unknown'])

export function isStartRepoName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    REPO_NAME.test(value) &&
    value !== '.' &&
    value !== '..' &&
    value !== '.git' &&
    !value.startsWith('-')
  )
}

export function startRepoSlug(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 100)
  let start = 0
  let end = slug.length

  while (start < end && slug[start] === '-') start++
  while (end > start && slug[end - 1] === '-') end--

  return slug.slice(start, end)
}

export function parseStartResult(value: unknown): StartResult | null {
  const r = value as Partial<StartResult> | null

  if (
    !r ||
    (r.fullName !== null && (typeof r.fullName !== 'string' || !r.fullName.includes('/'))) ||
    r.branch !== 'main'
  )
    return null
  if (r.error !== undefined) {
    const kind = (r.error as { kind?: unknown }).kind

    if (typeof kind !== 'string' || !START_ERRORS.has(kind as StartErrorKind)) return null
  }

  return {
    fullName: r.fullName,
    branch: 'main',
    ...(r.error ? { error: { kind: r.error.kind } } : {}),
  }
}

export function parseLocalRepos(value: unknown): LocalRepo[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown) => {
    const repo = item as Partial<LocalRepo> | null

    if (!repo || typeof repo.name !== 'string' || !isStartRepoName(repo.name)) return []
    if (repo.branch !== null && typeof repo.branch !== 'string') return []

    return [{ name: repo.name, branch: repo.branch ?? null }]
  })
}

export function parsePublishResult(value: unknown): PublishResult | null {
  const r = value as Partial<PublishResult> | null

  if (
    !r ||
    typeof r.fullName !== 'string' ||
    !r.fullName.includes('/') ||
    typeof r.branch !== 'string'
  )
    return null

  return { fullName: r.fullName, branch: r.branch }
}
