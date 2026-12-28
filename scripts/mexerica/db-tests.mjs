// Runs the backend suites that need a real MongoDB or Redis: db-tests.mjs <part> <parts> [base-rev],
// every suite without a base; `plan [base-rev]` prints how many machines they are worth instead.
// One that fails runs once more; only a repeated failure db-tests-known.json does not list exits 1.
import { execFileSync, spawnSync } from 'node:child_process'
import { appendFileSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND = 'apps/backend'
const SUITE_LIMIT_MS = 6 * 60_000
/** A change to one of these can change any suite. */
const GENERAL =
  /^(\.bun-version$|\.github\/workflows\/mexerica-db-tests\.yml$|scripts\/mexerica\/db-tests|apps\/backend\/(package\.json|bun\.lock|bunfig\.toml|tsconfig\.json|src\/test-preload\.ts)$)/
const CODE = /\.tsx?$/
const IMPORT = /(?:\bfrom|\bimport|\bimport\(|\bmodule\()\s*'([^']+)'/g

function filesUnder(dir) {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && CODE.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
}

// A type is gone when the code runs.
const TYPE_IMPORT = /\b(?:import|export) type [^']*'[^']+'/g

/** Repo-relative path → source text, for the backend's code. */
export function readSources(root) {
  return new Map(
    filesUnder(join(root, BACKEND, 'src')).map((path) => [
      relative(root, path),
      readFileSync(path, 'utf8'),
    ]),
  )
}

export const needsDatabase = (path, text) =>
  path.endsWith('.mongo.test.ts') ||
  (path.endsWith('.test.ts') && /process\.env\.TEST_(REDIS_URL|BOT_STORAGE_S3_ENDPOINT)/.test(text))

function importsOf(path, text, sources) {
  return [...text.replace(TYPE_IMPORT, '').matchAll(IMPORT)].flatMap(([, spec]) => {
    if (!/^(@\/|\.)/.test(spec)) return []
    const target = spec.startsWith('.')
      ? join(dirname(path), spec)
      : join(BACKEND, 'src', spec.slice(2))
    const found = [target, `${target}.ts`, `${target}.tsx`, join(target, 'index.ts')]

    return found.find((candidate) => sources.has(candidate)) ?? []
  })
}

const isBackendAsset = (path) =>
  path.startsWith(`${BACKEND}/`) && !path.endsWith('.md') && !CODE.test(path)

/** The suites a change to these files can affect; every one when there is no change to follow. */
export function selectSuites(sources, changed) {
  const suites = [...sources].filter(([path, text]) => needsDatabase(path, text)).map(([p]) => p)

  if (!changed || changed.some((path) => GENERAL.test(path) || isBackendAsset(path)))
    return suites.sort()
  const importers = new Map()

  for (const [path, text] of sources)
    for (const target of importsOf(path, text, sources))
      importers.set(target, [...(importers.get(target) ?? []), path])
  const reached = new Set(changed)

  // A Set visits what is added while it is being walked.
  for (const path of reached)
    for (const importer of importers.get(path) ?? []) reached.add(importer)

  return suites.filter((path) => reached.has(path)).sort()
}

// Seconds on a hosted runner. Every suite costs about a second to start, whatever its size;
// these few wait on real timers or load a lot, and one part with two of them holds the round.
const USUAL_SECONDS = 1.3
const SLOW_SECONDS = {
  'src/lib/crash-reports.mongo.test.ts': 40,
  'src/mexerica/turn-pause/chat.mongo.test.ts': 33,
  'src/lib/agent/trigger-lost-turn.mongo.test.ts': 30,
  'src/mexerica/team-data/team-data.mongo.test.ts': 26,
  'src/mexerica/queue-delivery/moved.mongo.test.ts': 19,
  'src/lib/agent/session-queue.test.ts': 18,
  'src/mexerica/search/pdf-search.mongo.test.ts': 12,
}

export const secondsOf = (suite) => SLOW_SECONDS[relative(BACKEND, suite)] ?? USUAL_SECONDS

/** Each machine runs two lanes of 120 s at a time (mexerica-db-tests.yml). */
const PART_SECONDS = 240
const MOST_PARTS = 3

/** The parts worth a machine each: none without a suite, more as there is more to run. */
export function planParts(suites) {
  const seconds = suites.reduce((total, suite) => total + secondsOf(suite), 0)
  const count = Math.min(MOST_PARTS, Math.ceil(seconds / PART_SECONDS))

  return Array.from({ length: count }, (_, i) => i + 1)
}

/** This part's suites: the slowest first, each to the part with the least so far. */
export function partOf(suites, weigh, part, parts) {
  const loads = Array.from({ length: parts }, () => ({ total: 0, suites: [] }))
  const bySize = suites
    .map((suite) => ({ suite, weight: weigh(suite) }))
    .sort((a, b) => b.weight - a.weight || a.suite.localeCompare(b.suite))

  for (const { suite, weight } of bySize) {
    const least = loads.reduce((min, load) => (load.total < min.total ? load : min))

    least.total += weight
    least.suites.push(suite)
  }

  return loads[part - 1].suites
}

/** What bun's output and exit say of a suite. A test that skipped never touched the database. */
export function verdictOf(code, output) {
  const names = (kind) => [
    ...new Set(
      [...output.matchAll(new RegExp(`^\\(${kind}\\) (.*?)(?: \\[[\\d.]+m?s\\])?$`, 'gm'))].map(
        (m) => m[1],
      ),
    ),
  ]
  const failed = names('fail')
  const skipped = names('skip')

  return { ok: code === 0 && skipped.length === 0, failed, skipped }
}

// known: each test that failed or skipped twice is listed, by name or by "*" for the whole suite.
// unstable: the second run passed.
export function outcomeOf(suite, runs, known) {
  if (runs[0].ok) return 'passed'
  const last = runs.at(-1)

  if (last.ok) return 'unstable'
  const listed = known[suite] ?? {}
  const tests = [...last.failed, ...last.skipped]

  return tests.length > 0 && tests.every((test) => listed[test] ?? listed['*']) ? 'known' : 'new'
}

/** One process and one MongoDB database for the suite. */
function runSuite(root, suite, attempt) {
  const started = Date.now()
  const { status, stdout, stderr, error } = spawnSync('bun', ['test', relative(BACKEND, suite)], {
    cwd: join(root, BACKEND),
    env: {
      ...process.env,
      MONGODB_DB: `nuphos_test_${attempt}_${suite.replace(/\W+/g, '_').slice(-24)}`,
    },
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
    timeout: SUITE_LIMIT_MS,
    killSignal: 'SIGKILL',
  })
  const output = [stdout, stderr, error?.message].filter(Boolean).join('\n')

  return { ...verdictOf(status, output), output, seconds: (Date.now() - started) / 1000 }
}

function print(suite, outcome, runs) {
  const seconds = runs.map((run) => `${run.seconds.toFixed(0)} s`).join(' + ')

  console.log(`${outcome.padEnd(8)} ${suite} (${seconds})`)
  if (outcome === 'passed') return
  for (const [i, run] of runs.entries()) {
    if (run.ok) continue
    console.log(`::group::${suite}, run ${i + 1}`)
    console.log(run.output.split('\n').slice(-250).join('\n'))
    console.log('::endgroup::')
  }
}

function summarize(results, total) {
  const rows = results
    .filter(({ outcome }) => outcome !== 'passed')
    .map(({ suite, outcome, runs }) => {
      const { failed, skipped } = runs[0]
      const tests = [...failed, ...skipped.map((test) => `${test} (skipped)`)]
      const text = tests.join('<br>').replaceAll('|', '\\|') || 'no test named'

      return `| ${outcome} | \`${relative(BACKEND, suite)}\` | ${text} |`
    })
  const passed = results.length - rows.length
  const lines = [
    `${passed} of ${results.length} suites passed here; the change reaches ${total}.`,
    ...(rows.length ? ['', '| Result | Suite | Tests |', '| --- | --- | --- |', ...rows] : []),
  ]

  console.log(lines.join('\n'))
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`)
}

function main(args) {
  const planning = args[0] === 'plan'
  const [part, parts, base] = planning ? [null, null, args[1]] : args
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  const changedSince = (rev) =>
    git('diff', '-z', '--name-only', '--no-renames', `${rev}...HEAD`).split('\0').filter(Boolean)
  const known = JSON.parse(readFileSync(new URL('db-tests-known.json', import.meta.url), 'utf8'))
  const selected = selectSuites(readSources(root), base ? changedSince(base) : null)

  if (planning) {
    console.log(`parts=${JSON.stringify(planParts(selected))}`)

    return
  }
  const mine = partOf(selected, secondsOf, Number(part), Number(parts))
  // One at a time: some suites count what the whole server reads.
  const results = mine.map((suite) => {
    const runs = [runSuite(root, suite, 1)]

    if (!runs[0].ok) runs.push(runSuite(root, suite, 2))
    const outcome = outcomeOf(suite, runs, known)

    print(suite, outcome, runs)

    return { suite, outcome, runs }
  })

  summarize(results, selected.length)
  if (results.some(({ outcome }) => outcome === 'new')) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
