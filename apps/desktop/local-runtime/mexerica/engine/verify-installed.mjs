import { execFileSync } from 'node:child_process'
import { lstat, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { verifiedWorkspace } from '../../../electron/main/mexerica/engine/workspace-worker.ts'

import { editPackage } from '../../../electron/main/mexerica/engine/edit-inventory.ts'
import { mutationPackage } from '../../../electron/main/mexerica/engine/workspace-mutation-package.ts'
import { checked } from './archives.mjs'
import { checkDesktopEngine } from './mac.mjs'

export function requireComplete({ tests, passed, skipped = 0, failed = 0, cancelled = 0 }) {
  if (
    !Number.isSafeInteger(tests) ||
    tests < 8 ||
    tests !== passed ||
    skipped !== 0 ||
    failed !== 0 ||
    cancelled !== 0
  )
    throw new Error('Incomplete installed workspace checks')
}

function results(report, minimum) {
  const count = (name) => Number(new RegExp(`^# ${name} (\\d+)import { execFileSync } from 'node:child_process'
import { lstat, readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { verifiedWorkspace } from '../../../electron/main/mexerica/engine/workspace-worker.ts'

import { editPackage } from '../../../electron/main/mexerica/engine/edit-inventory.ts'
import { mutationPackage } from '../../../electron/main/mexerica/engine/workspace-mutation-package.ts'
import { checked } from './archives.mjs'
import { checkDesktopEngine } from './mac.mjs'

export function requireComplete({ tests, passed, skipped = 0, failed = 0, cancelled = 0 }) {
  if (
    !Number.isSafeInteger(tests) ||
    tests < 8 ||
    tests !== passed ||
    skipped !== 0 ||
    failed !== 0 ||
    cancelled !== 0
  )
    throw new Error('Incomplete installed workspace checks')
}

, 'mu').exec(report)?.[1])
  const result = {
    tests: count('tests'),
    passed: count('pass'),
    skipped: count('skipped'),
    failed: count('fail'),
    cancelled: count('cancelled'),
  }

  requireComplete(result)
  if (result.passed < minimum) throw new Error('Missing installed application checks')
  return result
}

function raceChecks(binary, workspace) {
  const suite = fileURLToPath(new URL('mutation-worker.test.mjs', import.meta.url))
  const report = execFileSync('/usr/bin/unshare', [
    '-Urnm', '--propagation', 'private', binary, '--test', '--test-reporter=tap', suite,
  ], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120000,
    env: {
      PATH: '/usr/sbin:/usr/bin:/sbin:/bin',
      LANG: 'C',
      ELECTRON_RUN_AS_NODE: '1',
      MEXERICA_TEST_EDIT_RESOURCES: workspace,
      MEXERICA_TEST_MUTATION_MOUNTS: '1',
    },
  })

  return results(report, 20)
}

export async function verifyInstalled({ resources, archives, editor = false }) {
  if (!resources || !path.isAbsolute(resources)) throw new Error('Expected installed resources')
  if (!archives || !path.isAbsolute(archives)) throw new Error('Expected pinned search archives')
  if (process.platform !== 'linux') throw new Error('Linux network isolation required')
  const directory = await realpath(resources)

  checkDesktopEngine(directory, 'linux')
  const workspace = path.join(directory, 'mexerica-workspace')
  const binary = path.join(path.dirname(directory), 'mexerica')

  if (!(await lstat(binary)).isFile()) throw new Error('Expected installed Desktop binary')
  await verifiedWorkspace(workspace)
  if (editor) {
    for (const { file, sha256 } of [editPackage, mutationPackage, mutationPackage.native]) {
      const target = path.join(workspace, file)
      const stat = await lstat(target)

      if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o333) !== 0)
        throw new Error('Expected read-only editor program')
      checked(await readFile(target), sha256)
    }
  }
  const tests = [
    'installed-runtime.test.mjs',
    'search-prepare.test.mjs',
    'workspace-session.test.mjs',
    ...(editor ? ['edit-session.test.mjs'] : []),
  ].map((file) => fileURLToPath(new URL(file, import.meta.url)))
  const report = execFileSync(
    '/usr/bin/unshare',
    [
      '-U',
      '--map-current-user',
      '--keep-caps',
      '-n',
      '/bin/sh',
      '-ec',
      'ip link set lo up; exec setpriv --bounding-set=-all --inh-caps=-all --ambient-caps=-all "$@"',
      'inspection',
      binary,
      '--test',
      '--test-reporter=tap',
      ...tests,
    ],
    {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 120000,
      env: {
        PATH: '/usr/sbin:/usr/bin:/sbin:/bin',
        LANG: 'C',
        ELECTRON_RUN_AS_NODE: '1',
        MEXERICA_TEST_WORKSPACE_RESOURCES: directory,
        ...(editor && { MEXERICA_TEST_EDIT_RESOURCES: workspace }),
        MEXERICA_SEARCH_TEST_ARCHIVES: await realpath(archives),
      },
    },
  )
  const installed = results(report, editor ? 10 : 9)

  return editor
    ? { installed, node: raceChecks(process.execPath, workspace), electron: raceChecks(binary, workspace) }
    : { installed }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [resources, archives, flag, ...extra] = process.argv.slice(2)

  try {
    if (extra.length || (flag !== undefined && flag !== '--editor'))
      throw new Error('Invalid gate options')
    console.log(await verifyInstalled({ resources, archives, editor: flag === '--editor' }))
  } catch {
    console.error('Installed workspace verification failed')
    process.exitCode = 1
  }
}
