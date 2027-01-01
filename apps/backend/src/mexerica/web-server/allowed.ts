// The closed list of what is passed to the API: the routes of routes.json, made from the page's
// code by apps/desktop/web/routes.mjs, and nothing else.
import list from './routes.json'

type Pattern = { method: string; parts: (string | null)[]; literals: number; rest: boolean }

function parse(key: string): Pattern {
  const [method = '', path = ''] = key.split(' ')
  // A parameter may carry its own shape, `:id{…}`; only that it is one value matters here.
  const parts = path.split('/').map((part) => (part.startsWith(':') || part === '*' ? null : part))

  return {
    method,
    parts,
    literals: parts.filter((part) => part !== null).length,
    rest: path.endsWith('/*'),
  }
}

const fits = (pattern: Pattern, method: string, parts: string[]) =>
  pattern.method === method &&
  (pattern.rest ? parts.length >= pattern.parts.length : parts.length === pattern.parts.length) &&
  pattern.parts.every((part, i) => (part === null ? parts[i] !== '' : part === parts[i]))

/**
 * A route of the API that is not on the list wins over a listed one that takes a value where it
 * has a word, the way the API itself would choose it.
 */
export function createMatcher(passed: string[], all: string[]) {
  const open = passed.map(parse)
  const listed = new Set(passed)
  const closed = all.filter((key) => !listed.has(key)).map(parse)
  const best = (patterns: Pattern[], method: string, parts: string[]) =>
    Math.max(-1, ...patterns.filter((p) => fits(p, method, parts)).map((p) => p.literals))

  return (method: string, path: string) => {
    const parts = path.split('/')
    const found = best(open, method, parts)

    return found >= 0 && best(closed, method, parts) <= found
  }
}

export type IsPassed = ReturnType<typeof createMatcher>

/** `all` is every route of the API, as the entry of the server reads them. */
export const passedBy = (all: string[]) => createMatcher(list.passed, all)

/** Letters, digits, `-`, `_` and `~` are never written as `%xx` by a client of ours. */
const PLAIN_ENCODED = /%(?:2d|5f|7e|3\d|[46][1-9a-f]|[57][0-9a])/iu

/**
 * The path as the API will read it, or null for one that could be read two ways. The URL parser
 * has already resolved `..`, in any spelling.
 */
export function apiPath(pathname: string): string | null {
  const path = pathname.slice('/api'.length)

  return /\/\/|%2f|%5c|%00|%2e|\\/iu.test(path) || PLAIN_ENCODED.test(path) || !path.startsWith('/')
    ? null
    : path
}
