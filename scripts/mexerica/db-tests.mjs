// Runs the backend suites that need a real MongoDB or Redis (.github/workflows/mexerica-db-tests.yml):
// node scripts/mexerica/db-tests.mjs <part> <parts> <base-rev>. A failing suite runs once more, and
// only a failure that repeats and db-tests-known.json does not list makes it exit 1.
import { execFileSync, spawn } from 'node:child_process'
import { appendFileSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND = 'apps/backend'
const WORKERS = 3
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
  (path.endsWith('.test.ts') && text.includes('process.env.TEST_REDIS_URL'))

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

/** The suites a change to these files can affect. */
export function selectSuites(sources, changed) {
  const suites = [...sources].filter(([path, text]) => needsDatabase(path, text)).map(([p]) => p)

  if (changed.some((path) => GENERAL.test(path) || isBackendAsset(path))) return suites.sort()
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

/** This part's suites: the largest first, each to the part with the least so far. */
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

/** new: failed twice and is not listed. known: failed and is listed. unstable: passed the second time. */
export function outcomeOf(suite, runs, known) {
  if (runs[0].ok) return 'passed'
  if (known[suite]) return 'known'

  return runs.at(-1).ok ? 'unstable' : 'new'
}

function runSuite(root, suite, worker, attempt) {
  const { TEST_MONGODB_URI, TEST_REDIS_URL } = process.env
  const name = suite.replace(/\W+/g, '_').slice(-24)
  const started = Date.now()

  return new Promise((done) => {
    const child = spawn('bun', ['test', relative(BACKEND, suite)], {
      cwd: join(root, BACKEND),
      env: {
        ...process.env,
        MONGODB_URI: TEST_MONGODB_URI,
        MONGODB_DB: `nuphos_test_${worker}_${attempt}_${name}`,
        // A suite may flush the Redis database it is given.
        TEST_REDIS_URL: `${TEST_REDIS_URL}/${worker}`,
      },
    })
    let output = ''
    const limit = setTimeout(() => {
      output += `\n(fail) stopped after ${SUITE_LIMIT_MS / 60_000} minutes\n`
      child.kill('SIGKILL')
    }, SUITE_LIMIT_MS)

    for (const stream of [child.stdout, child.stderr])
      stream.on('data', (chunk) => {
        output += chunk
      })
    child.on('close', (code) => {
      clearTimeout(limit)
      done({ ...verdictOf(code, output), output, seconds: (Date.now() - started) / 1000 })
    })
  })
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

async function main([part, parts, base]) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  const changed = git('diff', '-z', '--name-only', '--no-renames', `${base}...HEAD`)
    .split('\0')
    .filter(Boolean)
  const known = JSON.parse(readFileSync(new URL('db-tests-known.json', import.meta.url), 'utf8'))
  const selected = selectSuites(readSources(root), changed)
  const mine = partOf(selected, (s) => statSync(join(root, s)).size, Number(part), Number(parts))
  const queue = [...mine]
  const results = []

  const work = async (worker) => {
    for (let suite = queue.shift(); suite; suite = queue.shift()) {
      const runs = [await runSuite(root, suite, worker, 1)]

      if (!runs[0].ok) runs.push(await runSuite(root, suite, worker, 2))
      const outcome = outcomeOf(suite, runs, known)

      results.push({ suite, outcome, runs })
      print(suite, outcome, runs)
    }
  }

  await Promise.all(Array.from({ length: WORKERS }, (_, worker) => work(worker)))
  summarize(results, selected.length)
  if (results.some(({ outcome }) => outcome === 'new')) process.exitCode = 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2))
