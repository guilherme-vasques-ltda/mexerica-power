#!/usr/bin/env node
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Runs only the guards that the current change can break: `bun run check:changed [--fix]`.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = path.resolve(import.meta.dirname, '..')
const CODE = /\.(?:ts|tsx|mts|js|jsx|mjs|cjs)$/u
const FORMATTED = /\.(?:js|jsx|mjs|cjs|ts|tsx|json|css|scss|html|md|ya?ml)$/iu
const LOCALES = 'apps/desktop/src/i18n/'
const LINT_SCOPES = [
  { cwd: 'apps/backend', prefix: 'apps/backend/' },
  { cwd: 'apps/desktop', prefix: 'apps/desktop/' },
  { cwd: '.', prefix: 'scripts/', keepPath: true },
]

const under = (files, ...prefixes) =>
  files.some((file) => prefixes.some((prefix) => file.startsWith(prefix)))

function lintSteps(files, fix) {
  return LINT_SCOPES.flatMap(({ cwd, prefix, keepPath }) => {
    const own = files.filter((file) => file.startsWith(prefix) && CODE.test(file))

    if (own.length === 0) return []
    const names = own.map((file) => (keepPath ? file : file.slice(prefix.length)))

    return [
      {
        name: `lint ${cwd}`,
        cwd,
        command: ['node_modules/.bin/eslint', '--quiet', ...(fix ? ['--fix'] : []), ...names],
        hint: 'Over 300 lines? Move a cohesive part to a new file next to it; do not squeeze lines.',
      },
    ]
  })
}

function i18nSteps(files) {
  if (!under(files, LOCALES, 'apps/ios/', 'apps/android/')) return []

  return [
    { name: 'i18n (21 languages)', command: ['node', 'scripts/i18n-check.mjs'] },
    {
      name: 'i18n (keys, wording)',
      cwd: 'apps/desktop',
      command: [
        'node',
        '--experimental-strip-types',
        '--experimental-test-module-mocks',
        '--test',
        'src/i18n/*.test.ts',
      ],
      hint: 'Unsorted keys: node apps/desktop/scripts/sort-locales.mjs',
    },
  ]
}

function backendSteps(files) {
  const steps = []

  if (under(files, 'apps/backend/src/')) {
    steps.push({
      name: 'route and collection tables',
      cwd: 'apps/backend',
      command: [
        'bun',
        'test',
        'src/routes/route-access.test.ts',
        'src/routes/reserved-access.test.ts',
      ],
      hint: 'A new route goes in src/routes/route-access.json with the role its gate enforces.',
    })
  }

  if (under(files, 'apps/backend/src/config', 'apps/backend/.env.example', 'deploy/')) {
    steps.push(
      {
        name: 'env vars match .env.example',
        cwd: 'apps/backend',
        command: ['bun', 'test', 'src/config.env-sync.test.ts'],
      },
      {
        name: 'production recipe has every flag',
        command: ['bash', 'scripts/mexerica/receita-flags.sh'],
        hint: 'Add the flag to deploy/mexerica/docker-compose.override.yml and env.exemplo.',
      },
    )
  }

  return steps
}

/** The guards worth running for these files, cheapest knowledge first. */
export function planSteps(files, { fix = false } = {}) {
  const formatted = files.filter((file) => FORMATTED.test(file))
  const steps = [...lintSteps(files, fix), ...i18nSteps(files), ...backendSteps(files)]

  if (formatted.length > 0) {
    steps.push({
      name: 'format',
      command: [
        'node_modules/.bin/prettier',
        '--ignore-unknown',
        fix ? '--write' : '--check',
        '--',
        ...formatted,
      ],
    })
  }

  if (files.some((file) => CODE.test(file) && under([file], 'apps/', 'packages/'))) {
    steps.push({
      name: 'layer imports',
      command: ['node', 'scripts/check-layer-imports.mjs'],
      hint: 'Never raise a ceiling. Backend: take TeamAuthVariables from @/lib/identity/request-variables and receive the role gate from src/routes/teams.ts. Desktop: shared types live in apps/desktop/shared/.',
    })
  }

  return steps
}

const MANUAL = 'apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/'

/** What no guard can decide, said out loud so it is a choice and not an oversight. */
export function reminders(files) {
  const notes = []

  if (under(files, LOCALES) && !under(files, MANUAL)) {
    notes.push(`Texts changed but no guide did. A change people notice also updates ${MANUAL}`)
  }

  return notes
}

const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()

function changedFiles() {
  const base = git('merge-base', 'HEAD', 'origin/main') || 'HEAD'
  const names = `${git('diff', '--name-only', base)}\n${git('ls-files', '--others', '--exclude-standard')}`

  return [...new Set(names.split('\n'))].filter((file) => file && existsSync(path.join(ROOT, file)))
}

function run({ name, cwd = '.', command, hint }) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { cwd: path.join(ROOT, cwd) })
    let output = ''

    const collect = (chunk) => {
      output += chunk
    }

    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.on('error', (error) => resolve({ name, hint, code: 127, output: error.message }))
    child.on('close', (code) => resolve({ name, hint, code: code ?? 1, output }))
  })
}

function report({ name, hint, code, output }) {
  console.log(`${code === 0 ? 'ok  ' : 'FAIL'}  ${name}`)

  if (code === 0) return
  const lines = output.split('\n').filter((line) => line && !/^\{"ts"|^\(pass\)|^✔/u.test(line))

  console.log(lines.slice(-40).join('\n'))
  if (hint) console.log(`hint: ${hint}`)
}

async function main() {
  const fix = process.argv.includes('--fix')
  const files = changedFiles()

  if (fix && under(files, LOCALES)) {
    spawnSync('node', ['apps/desktop/scripts/sort-locales.mjs'], { cwd: ROOT })
  }
  const steps = planSteps(files, { fix })
  // Fixers write files, so they finish before anything reads them.
  const writes = steps.filter((step) => fix && /^(?:lint|format)/u.test(step.name))
  const failed = []

  const settle = (result) => {
    report(result)
    if (result.code !== 0) failed.push(result.name)
  }

  for (const step of writes) settle(await run(step))
  await Promise.all(
    steps.filter((step) => !writes.includes(step)).map((step) => run(step).then(settle)),
  )
  console.log(
    `\n${files.length} changed files, ${failed.length} failing: ${failed.join(', ') || 'none'}`,
  )
  for (const note of reminders(files)) console.log(`note: ${note}`)
  console.log('Not covered: typecheck, the tests of the feature, and looking at the screen.')

  return failed.length === 0
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const clean = await main()

  process.exit(clean ? 0 : 1)
}
