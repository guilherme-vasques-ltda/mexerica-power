import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const electronDir = path.resolve(here, '../..')
const notesDir = path.join(electronDir, 'mexerica/project-notes')
const rel = (file: string) => path.relative(electronDir, file).split(path.sep).join('/')

function allTs(dir: string): string[] {
  const found: string[] = []

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)

    if (entry.isDirectory()) found.push(...allTs(full))
    else if (entry.isFile() && entry.name.endsWith('.ts')) found.push(full)
  }

  return found.sort()
}

function resolveImport(from: string, spec: string): string | null {
  const clean = spec.split('?')[0] ?? ''

  if (!clean.startsWith('.')) return null
  const base = path.resolve(path.dirname(from), clean)
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mjs`,
    `${base}.js`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
    ...(base.endsWith('.js') ? [`${base.slice(0, -3)}.ts`] : []),
  ]

  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate
    } catch {
      // Try the next candidate.
    }
  }

  return null
}

function importsOf(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8')
  const found: string[] = []
  const patterns = [
    /\b(?:import|export)\s+(?:type\s+)?(?:[^;]*?\s+from\s+)?['"]([^'"]+)['"]/gu,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/gu,
  ]

  for (const pattern of patterns)
    for (const match of text.matchAll(pattern)) {
      const resolved = resolveImport(file, match[1] ?? '')

      if (resolved) found.push(resolved)
    }

  return found
}

function turnSources(): string[] {
  const gatewayDir = path.join(electronDir, 'main/mexerica')

  return [
    ...allTs(path.join(electronDir, 'main/local-runtime')),
    ...allTs(path.join(electronDir, 'project-memory')),
    ...fs
      .readdirSync(gatewayDir)
      .filter((name) => /^ai-gateway.*\.ts$/u.test(name))
      .map((name) => path.join(gatewayDir, name)),
  ].sort()
}

function importClosure(starts: string[]): Set<string> {
  const seen = new Set<string>()
  const queue = [...starts]

  while (queue.length) {
    const file = queue.shift()

    if (!file || seen.has(file)) continue
    seen.add(file)
    for (const next of importsOf(file)) if (!seen.has(next)) queue.push(next)
  }

  return seen
}

const notesFiles = {
  rows: path.join(notesDir, 'rows.ts'),
  seal: path.join(notesDir, 'seal.ts'),
  privateNotes: path.join(notesDir, 'private-notes.ts'),
}

test('the turn path never reaches the sealed notes reader, cipher or IPC module', () => {
  const forbidden = new Set(Object.values(notesFiles))
  const closure = importClosure(turnSources())
  const reached = [...closure].filter((file) => forbidden.has(file))

  assert.deepEqual(reached.map(rel), [], `turn path reaches ${reached.map(rel).join(', ')}`)
})

test('outside the notes folder, only the known project IPC imports the notes modules', () => {
  const targets = new Set(Object.values(notesFiles))
  const importers = new Set<string>()

  for (const file of allTs(electronDir)) {
    if (file.startsWith(notesDir + path.sep)) continue
    if (importsOf(file).some((target) => targets.has(target))) importers.add(rel(file))
  }

  assert.deepEqual([...importers].sort(), ['mexerica/projects.ts'])
})

test('the notes folder never logs, reports or writes decrypted note text to disk', () => {
  const self = path.join(notesDir, 'turn-isolation.test.ts')
  const files = allTs(notesDir).filter((file) => file !== self)
  const logPatterns = [
    /\bconsole\s*\./u,
    /\b(?:logger|logEvent|logError|logWarn|logInfo)\b/u,
    /\bSentry\b/u,
    /\bcaptureException\b/u,
    /\b(?:telemetry|trackEvent|trackMetric|analytics)\b/u,
  ]
  const offenders = files.flatMap((file) => {
    const text = fs.readFileSync(file, 'utf8')

    return logPatterns
      .filter((pattern) => pattern.test(text))
      .map((pattern) => `${rel(file)}: ${pattern}`)
  })

  assert.deepEqual(offenders, [])

  // The only files that write to disk keep key material or local state, never note text:
  // key-cache.ts stores keyring keys in the system keychain (or a dev-only YAML file when
  // secure storage is off); local-state.ts stores trusted device fingerprints, seen versions
  // and HMAC key checks; private-notes.test.ts is a test fixture writing its temp YAML.
  const writers = files
    .filter((file) =>
      /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|writeYaml|createWriteStream)\b/u.test(
        fs.readFileSync(file, 'utf8'),
      ),
    )
    .map(rel)

  assert.deepEqual(writers, [
    'mexerica/project-notes/key-cache.ts',
    'mexerica/project-notes/local-state.ts',
    'mexerica/project-notes/private-notes.test.ts',
  ])
})
