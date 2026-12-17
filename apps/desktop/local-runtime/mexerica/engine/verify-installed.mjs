import { execFileSync } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { verifiedWorkspace } from '../../../electron/main/mexerica/engine/workspace-worker.ts'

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

export async function verifyInstalled({ resources, archives }) {
  if (!resources || !path.isAbsolute(resources)) throw new Error('Expected installed resources')
  if (!archives || !path.isAbsolute(archives)) throw new Error('Expected pinned search archives')
  if (process.platform !== 'linux') throw new Error('Linux network isolation required')
  const directory = await realpath(resources)

  checkDesktopEngine(directory, 'linux')
  await verifiedWorkspace(path.join(directory, 'mexerica-workspace'))
  const tests = ['search-prepare.test.mjs', 'workspace-session.test.mjs'].map((file) =>
    fileURLToPath(new URL(file, import.meta.url)),
  )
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
      process.execPath,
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
        MEXERICA_TEST_WORKSPACE_RESOURCES: directory,
        MEXERICA_SEARCH_TEST_ARCHIVES: await realpath(archives),
      },
    },
  )
  const count = (name) => Number(new RegExp(`^# ${name} (\\d+)$`, 'mu').exec(report)?.[1])
  const result = {
    tests: count('tests'),
    passed: count('pass'),
    skipped: count('skipped'),
    failed: count('fail'),
    cancelled: count('cancelled'),
  }

  requireComplete(result)
  return result
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [resources, archives] = process.argv.slice(2)

  try {
    console.log(await verifyInstalled({ resources, archives }))
  } catch {
    console.error('Installed workspace verification failed')
    process.exitCode = 1
  }
}
