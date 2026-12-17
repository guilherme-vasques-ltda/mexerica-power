import { baselinePath, classifyPath, sha256 } from './visible-brand-policy.mjs'

const keys = ['rule', 'path', 'context', 'value', 'count', 'issue', 'reason']
const reducibleRules = /^VB00[124]$/

export function fingerprintFinding({ rule, path, context, value }) {
  return sha256(JSON.stringify([rule, path, context, value]))
}

export function validateBaseline(json) {
  const parsed = JSON.parse(json)

  if (parsed?.version !== 1 || !Array.isArray(parsed.entries) || Object.keys(parsed).length !== 2) {
    throw new Error(`Invalid ${baselinePath} schema`)
  }
  const entries = new Map()

  for (const [index, entry] of parsed.entries.entries()) {
    if (!validEntry(entry)) throw new Error(`Invalid baseline entry ${index + 1}`)
    const key = fingerprintFinding(entry)

    if (entries.has(key)) throw new Error(`Duplicate baseline entry ${index + 1}`)
    entries.set(key, entry)
  }

  return entries
}

function validEntry(entry) {
  return (
    entry &&
    Object.keys(entry).length === keys.length &&
    keys.every((key) => Object.hasOwn(entry, key)) &&
    keys
      .filter((key) => key !== 'count')
      .every((key) => typeof entry[key] === 'string' && entry[key].trim()) &&
    reducibleRules.test(entry.rule) &&
    classifyPath(entry.path) &&
    Number.isSafeInteger(entry.count) &&
    entry.count > 0 &&
    /^MEP-[1-9]\d*$/.test(entry.issue)
  )
}

function group(findings) {
  const groups = new Map()

  for (const finding of findings) {
    const key = fingerprintFinding(finding)

    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(finding)
  }

  return groups
}

export function compareFindings(baseFindings, headFindings, trusted, proposed) {
  const base = group(baseFindings)
  const head = group(headFindings)
  const violations = []
  const stale = []
  const unauthorized = []

  for (const [key, findings] of head) {
    const allowed = Math.min(
      trusted.get(key)?.count ?? 0,
      proposed.get(key)?.count ?? 0,
      base.get(key)?.length ?? 0,
    )

    violations.push(...findings.slice(allowed))
  }
  for (const [key, entry] of proposed) {
    const previous = trusted.get(key)
    const actual = head.get(key)?.length ?? 0

    if (
      !previous ||
      entry.count > previous.count ||
      entry.issue !== previous.issue ||
      entry.reason !== previous.reason
    ) {
      unauthorized.push(entry)
    }
    if (entry.count > actual) stale.push({ ...entry, actual })
  }

  return { violations, stale, unauthorized }
}
