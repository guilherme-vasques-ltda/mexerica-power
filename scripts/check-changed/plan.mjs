// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Decides which guards a set of changed files can break.
import path from 'node:path'

const CODE = /\.(?:ts|tsx|mts|js|jsx|mjs|cjs)$/u
const FORMATTED = /\.(?:js|jsx|mjs|cjs|ts|tsx|json|css|scss|html|md|ya?ml)$/iu

export const LOCALES = 'apps/desktop/src/i18n/'
// No code of the two apps imports these, so an edit there leaves their lint result standing.
const NOT_READ_BY_APPS = /\.md$|^(?:apps\/(?:ios|android)|deploy|docs|scripts)\//u
const LINT_SCOPES = [
  { cwd: 'apps/backend', prefix: 'apps/backend/', ignores: NOT_READ_BY_APPS },
  { cwd: 'apps/desktop', prefix: 'apps/desktop/', ignores: NOT_READ_BY_APPS },
  { cwd: '.', prefix: 'scripts/', keepPath: true },
]

export const under = (files, ...prefixes) =>
  files.some((file) => prefixes.some((prefix) => file.startsWith(prefix)))

function lintSteps(files, fix) {
  return LINT_SCOPES.flatMap(({ cwd, prefix, keepPath, ignores }) => {
    const own = files.filter((file) => file.startsWith(prefix) && CODE.test(file))

    if (own.length === 0) return []
    const names = own.map((file) => (keepPath ? file : file.slice(prefix.length)))

    return [
      {
        name: `lint ${cwd}`,
        heavy: true,
        cwd,
        ignores,
        needs: path.join(cwd, 'node_modules/.bin/eslint'),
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
      needs: 'apps/desktop/node_modules',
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
      needs: 'apps/backend/node_modules',
      command: [
        'bun',
        'test',
        'src/routes/route-access.test.ts',
        'src/routes/reserved-access.test.ts',
      ],
      hint: 'A new route goes in src/routes/route-access.json with the role its gate enforces.',
    })
  }

  if (under(files, 'apps/backend/src/')) {
    steps.push({
      name: 'features that ship switched off',
      cwd: 'apps/backend',
      needs: 'apps/backend/node_modules',
      command: ['bun', 'test', 'src/config.off-by-default.test.ts'],
    })
  }

  if (under(files, 'apps/backend/src/config', 'apps/backend/.env.example', 'deploy/')) {
    steps.push(
      {
        name: 'env vars match .env.example',
        cwd: 'apps/backend',
        needs: 'apps/backend/node_modules',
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
      needs: 'node_modules/.bin/prettier',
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
      needs: 'node_modules/typescript',
      command: ['node', 'scripts/check-layer-imports.mjs'],
      hint: 'Never raise a ceiling. Backend: take TeamAuthVariables from @/lib/identity/request-variables and receive the role gate from src/routes/teams.ts. Desktop: shared types live in apps/desktop/shared/.',
    })
  }

  const tested = files.filter(
    (file) =>
      CODE.test(file) &&
      under([file], 'apps/backend/src/', 'apps/desktop/src/', 'apps/desktop/electron/'),
  )

  if (tested.length > 0) {
    steps.push({
      name: 'related tests',
      heavy: true,
      tells: true,
      last: true,
      command: ['node', 'scripts/check-changed/related-tests.mjs', ...tested],
      hint: 'Was it already failing? bun run on:main <folder> <command…> runs it without your change.',
    })
  }

  return steps
}

const SCREEN = /^apps\/desktop\/src\/(?!.*\.test\.).*\.tsx$/u
const IOS_BUILD = /^apps\/ios\/.*\.(?:swift|pbxproj|plist)$/u
const MANUAL = 'apps/backend/src/lib/agent/builtin-skills/skills/mexerica/references/'

const OFF_LIST = 'apps/backend/src/config/off-by-default.json'
const WARN_MS = 14 * 86_400_000

/** Switched-off features whose day to decide is near, before the backend test starts to fail. */
function decisionsDue(read, now) {
  const { flags = {} } = JSON.parse(read(OFF_LIST) || '{}')

  return Object.entries(flags)
    .filter(([, { decideBy }]) => Date.parse(decideBy) - now <= WARN_MS)
    .map(([flag, { decideBy }]) => `${flag} (${decideBy})`)
}

/** What no guard can decide, said out loud so it is a choice and not an oversight. */
export function reminders(files, read, now = Date.now()) {
  const notes = []
  const due = under(files, 'apps/backend/src/') ? decisionsDue(read, now) : []

  if (due.length > 0) {
    notes.push(
      `Not about your change: these features ship switched off and need a decision by the day shown, or a backend test fails after it. Tell the maintainer: ${due.join(', ')}. The list is ${OFF_LIST}.`,
    )
  }

  if (under(files, LOCALES) && !under(files, MANUAL)) {
    notes.push(
      `Texts changed but no guide did. If a person notices this change, update the guide in ${MANUAL}; if not, say so.`,
    )
  }

  if (files.some((file) => IOS_BUILD.test(file))) {
    notes.push(
      'The iPhone app changed. The pull request compiles it and runs none of its tests. Push the branch and run `gh workflow run mexerica-prova-ios.yml --ref <branch>` with the tests of what changed; it is free.',
    )
  }

  for (const file of files) {
    if (!SCREEN.test(file)) continue
    const text = read(file)

    if (text.includes('useQuery(') && !/isError|isLoadingError|\.error\b|\berror\b/u.test(text)) {
      notes.push(
        `${file} reads data and never mentions a failed read. Show that it could not load, with a retry, apart from loading and empty.`,
      )
    }
  }

  return notes
}
