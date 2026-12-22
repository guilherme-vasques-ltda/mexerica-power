import assert from 'node:assert/strict'
import { before, mock, test } from 'node:test'

import { dropDevelopmentEnv } from './development-env.ts'

let guardPackagedBuild: typeof import('./packaged-debug-guard.ts').guardPackagedBuild
let findForbiddenSwitches: typeof import('./packaged-debug-guard.ts').findForbiddenSwitches

before(async () => {
  mock.module('electron', { namedExports: { app: { isPackaged: false } } })
  ;({ guardPackagedBuild, findForbiddenSwitches } = await import('./packaged-debug-guard.ts'))
})

const PLATFORMS = ['darwin', 'win32', 'linux'] as const

function run(
  argv: string[],
  { env = {}, isPackaged = true, platform = 'linux', switches = [] as string[] } = {},
) {
  const exits: number[] = []
  const logged: string[] = []
  const log = mock.method(console, 'error', (line: string) => logged.push(line))

  guardPackagedBuild(
    {
      isPackaged,
      commandLine: { hasSwitch: (name) => switches.includes(name) },
      exit: (code) => exits.push(code),
    },
    { argv: ['/opt/Mexerica/mexerica', ...argv], env, platform: platform as NodeJS.Platform },
  )
  log.mock.restore()

  return { exits, logged }
}

for (const platform of PLATFORMS) {
  test(`the installed app refuses debugging switches on ${platform}`, () => {
    for (const arg of [
      '--inspect',
      '--inspect-brk=9229',
      '--inspect_port=1',
      '--Remote-Debugging-Port=9222',
      '-remote-debugging-pipe',
      '--js-flags=--expose-gc',
      '--renderer-cmd-prefix=/srv/x',
      '--disable-web-security',
      '--ignore-certificate-errors',
    ]) {
      assert.deepEqual(run([arg], { platform }).exits, [1], arg)
    }
  })

  test(`ordinary launch arguments still open the installed app on ${platform}`, () => {
    const argv = [
      'mexerica://open?x=--inspect',
      '--no-sandbox',
      '--user-data-dir=/srv/profile',
      '--hidden',
      '--proxy-server=proxy:8080',
      '--updated',
    ]

    assert.deepEqual(run(argv, { platform }).exits, [])
  })
}

test('only Windows reads a slash as a switch', () => {
  assert.deepEqual(findForbiddenSwitches(['app', '/inspect'], 'win32'), ['inspect'])
  assert.deepEqual(findForbiddenSwitches(['app', '/inspect'], 'linux'), [])
})

test('a switch Chromium read but the arguments hide is refused too', () => {
  assert.deepEqual(run([], { switches: ['remote-debugging-port'] }).exits, [1])
})

test('the refusal names the switch and never its value', () => {
  const { logged } = run(['--renderer-cmd-prefix=/home/someone/secret'])

  assert.deepEqual(logged, ['[security] the installed app does not accept: --renderer-cmd-prefix'])
})

test('the installed app drops development variables and keeps the rest', () => {
  const env = {
    VITE_DEV_SERVER_URL: 'http://localhost:5173',
    ATLAS_DEV_CDP_PORT: '9222',
    NUPHOS_E2E_PICK_FILE: '/srv/x',
    MEXERICA_API_URL: 'https://self.hosted.test',
    NUPHOS_E2E: '1',
  }

  dropDevelopmentEnv({ env, versions: { electron: '45.0.0' } })

  assert.deepEqual(env, { MEXERICA_API_URL: 'https://self.hosted.test', NUPHOS_E2E: '1' })
})

test('a development run keeps its variables', () => {
  const env = { VITE_DEV_SERVER_URL: 'http://localhost:5173' }

  dropDevelopmentEnv({ env, versions: { electron: '45.0.0' }, defaultApp: true })
  dropDevelopmentEnv({ env, versions: {} })

  assert.deepEqual(env, { VITE_DEV_SERVER_URL: 'http://localhost:5173' })
})

test('the packaged smoke test keeps its CDP port, and nothing else', () => {
  const env = () => ({ NUPHOS_E2E: '1', MEXERICA_SMOKE_HOME: '/srv/mexerica-smoke-1' })
  const cdp = ['--remote-debugging-address=127.0.0.1', '--remote-debugging-port=9222']

  assert.deepEqual(run(cdp, { env: env() }).exits, [])
  assert.deepEqual(run([...cdp, '--inspect'], { env: env() }).exits, [1])
  assert.deepEqual(run(cdp, { env: { NUPHOS_E2E: '1' } }).exits, [1])
})

test('a development run keeps its debugging switches', () => {
  const result = run(['--inspect', '--remote-debugging-port=1'], { isPackaged: false })

  assert.deepEqual(result.exits, [])
})
