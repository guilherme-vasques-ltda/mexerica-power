// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

import { fakeCdpServer } from './smoke-cdp-client.test.mjs'
import {
  criticalRendererError,
  isolatedEnvironment,
  prepareTarget,
  runSmoke,
} from './smoke-cdp.mjs'

const FILE = fileURLToPath(import.meta.url)
const CLI = fileURLToPath(new URL('./smoke-cdp.mjs', import.meta.url))
const PROFILE = '[user-data] smoke isolation active'
const GOOD_EMAIL = 'smoke@example.invalid'

const criticalEvents = {
  exception: { method: 'Runtime.exceptionThrown' },
  console: { method: 'Runtime.consoleAPICalled', params: { type: 'error' } },
  log: { method: 'Log.entryAdded', params: { entry: { level: 'error', url: 'app://./chunk.js' } } },
  crashed: { method: 'Inspector.targetCrashed' },
}

async function fakeDesktop(mode) {
  const port = Number(
    process.argv.find((arg) => arg.startsWith('--remote-debugging-port=')).split('=')[1],
  )
  const profile = process.argv.find((arg) => arg.startsWith('--user-data-dir=')).split('=')[1]
  assert.equal(process.argv.includes('--remote-debugging-address=127.0.0.1'), true)
  assert.equal(process.argv.includes('--no-sandbox'), false)
  assert.equal(process.env.NUPHOS_E2E, '1')
  if (mode === 'exit') process.exit(13)
  if (mode === 'conflict') console.error('bind() failed: Address already in use (98)')
  if (mode === 'fuse') {
    console.error('fuse: device not found')
    process.exitCode = 1
    return
  }
  console.log('[user-data] using ' + (mode === 'wrong-profile' ? tmpdir() : profile))
  if (mode !== 'missing-marker') console.log(PROFILE)
  for (const [key, message] of [
    ['main-error', 'A JavaScript error occurred in the main process'],
    ['main-load', 'App threw an error during load'],
    ['main-rejection', '[unhandledRejection] simulated'],
    ['preload-error', 'Unable to load preload script: <private>'],
    ['page-error', '[did-fail-load] -6 ERR_FILE_NOT_FOUND app://./index.html'],
  ]) {
    if (mode === key) console.error(message)
  }
  if (mode === 'hang') {
    setInterval(() => {}, 1000)
    return
  }
  let value = ''
  let enabled = false
  let selected = false
  let evaluations = 0
  let reloadPending = false
  const cdp = fakeCdpServer({
    onCommand({ id, method, params }, peer) {
      let result = {}
      const initialLoad = mode === 'initial-load-then-reload' || mode === 'initial-load-only'
      const loaded = () => {
        peer.send({ method: 'Runtime.executionContextsCleared' })
        peer.send({ method: 'Page.loadEventFired' })
      }
      if (method === 'Page.enable' && initialLoad) loaded()
      if (method === 'Page.reload') {
        if (initialLoad) {
          reloadPending = true
          if (mode === 'initial-load-then-reload') {
            setTimeout(() => {
              reloadPending = false
              loaded()
            }, 250)
          }
        } else loaded()
        if (criticalEvents[mode]) peer.send(criticalEvents[mode])
        if (mode === 'disconnect') peer.disconnect()
      }
      if (method === 'Runtime.evaluate') {
        if (reloadPending) {
          peer.send({ id, result: { exceptionDetails: { text: 'Reload has not completed' } } })
          return
        }
        assert.equal(params.awaitPromise, true)
        assert.equal(params.returnByValue, true)
        if (params.expression.includes('function loginState')) {
          const loaded = mode !== 'empty' && mode !== 'splash'
          result = {
            result: { value: loaded ? { value, disabled: !enabled, focused: true } : null },
          }
        } else {
          assert.match(params.expression, /function preloadIpc/u)
          if (mode === 'ipc-hang') return
          const version = mode === 'wrong-version' ? 'invalid' : '1.2.3'
          const platform = mode === 'wrong-platform' ? 'unknown' : process.platform
          result = { result: { value: mode === 'no-preload' ? null : [version, platform] } }
          if (mode === 'ipc-rejected') result.exceptionDetails = { text: 'private details' }
          if (++evaluations === 2 && mode === 'late-error') peer.send(criticalEvents.console)
        }
      }
      if (method === 'Input.insertText') {
        assert.equal(params.text, GOOD_EMAIL)
        if (mode !== 'unreactive') {
          value = params.text
          enabled = true
        }
      }
      if (method === 'Input.dispatchKeyEvent' && params.type === 'rawKeyDown') {
        if (params.code === 'KeyA') {
          assert.equal(params.modifiers, process.platform === 'darwin' ? 4 : 2)
          selected = true
        }
        if (params.code === 'Backspace' && selected) {
          value = ''
          enabled = false
        }
      }
      peer.send({ id, result })
    },
  })
  await cdp.listen(port)
  console.log(`DevTools listening on ws://127.0.0.1:${port}/devtools/browser/test`)
}

async function directory(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'mexerica-smoke-test-')))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

async function file(name) {
  await mkdir(dirname(name), { recursive: true })
  await writeFile(name, '', { mode: 0o700 })
  return name
}

async function missing(name) {
  await assert.rejects(stat(name), { code: 'ENOENT' })
}

async function prepareFixture(t, platform, options) {
  const outer = await directory(t)
  const root = join(outer, 'profile')
  const artifacts = join(outer, 'releases Rẽ (漢)')
  const { env } = await isolatedEnvironment(root, {}, platform)
  return { root, env, platform, artifacts, addCleanup: (cleanup) => t.after(cleanup), ...options }
}

function runFixture(mode, options = {}) {
  const roots = []
  const pids = []
  const actions = []
  const prepare =
    options.prepare ??
    (async (_target, { root }) => {
      roots.push(root)
      return {
        executable: process.execPath,
        args: [FILE, '--fake-desktop', mode],
        cleanup: async () => {},
      }
    })
  const result = runSmoke('fixture', {
    environment: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      DISPLAY: ':smoke-test',
    },
    timeout: 2500,
    observationMs: 20,
    prepare,
    log: (message) => actions.push(message),
    start: (...args) => {
      const child = spawn(...args)
      if (child.pid) pids.push(child.pid)
      return child
    },
    ...options,
  })
  return { result, roots, pids, actions }
}

if (process.argv.includes('--fake-desktop')) {
  await fakeDesktop(process.argv[process.argv.indexOf('--fake-desktop') + 1])
} else {
  test('macOS bundle resolution accepts spaces, Unicode and parentheses', async (t) => {
    const context = await prepareFixture(t, 'darwin')
    const bundle = join(context.artifacts, 'Mexerica (测试).app')
    const executable = await file(join(bundle, 'Contents', 'MacOS', 'Mexerica'))
    assert.equal((await prepareTarget(bundle, context)).executable, executable)
  })

  test('mounts a DMG read-only and detaches exactly once', async (t) => {
    const calls = []
    const context = await prepareFixture(t, 'darwin', {
      run: async (command, args) => {
        calls.push([command, ...args])
        if (args[0] === 'attach')
          await file(join(args.at(-1), 'Mexerica.app', 'Contents', 'MacOS', 'Mexerica'))
      },
    })
    const disk = await file(join(context.artifacts, 'Mexerica.dmg'))
    const prepared = await prepareTarget(disk, context)
    const mount = join(context.root, 'artifact', 'mount')
    assert.equal(prepared.executable, join(mount, 'Mexerica.app', 'Contents', 'MacOS', 'Mexerica'))
    await Promise.all([prepared.cleanup(), prepared.cleanup()])
    assert.deepEqual(calls, [
      ['hdiutil', 'attach', disk, '-readonly', '-nobrowse', '-mountpoint', mount],
      ['hdiutil', 'detach', mount],
    ])
  })

  for (const code of ['EBUSY', 'EACCES']) {
    test(`detaches a DMG with a retry only when the failure is busy (${code})`, async (t) => {
      let attempts = 0
      let detachDeadline
      const cleanups = []
      const context = await prepareFixture(t, 'darwin', {
        addCleanup: (cleanup) => cleanups.push(cleanup),
        run: async (command, args, { deadline }) => {
          assert.equal(command, 'hdiutil')
          if (args[0] === 'attach') {
            await file(join(args.at(-1), 'Mexerica.app', 'Contents', 'MacOS', 'Mexerica'))
          } else {
            assert.deepEqual(args, ['detach', join(context.root, 'artifact', 'mount')])
            detachDeadline ??= deadline
            assert.equal(deadline, detachDeadline)
            if (++attempts === 1) throw Object.assign(new Error('detach failed'), { code })
          }
        },
      })
      const disk = await file(join(context.artifacts, 'Mexerica.dmg'))
      const prepared = await prepareTarget(disk, context)
      assert.deepEqual(cleanups, [prepared.cleanup])
      if (code === 'EBUSY') {
        await Promise.all([prepared.cleanup(), prepared.cleanup()])
        assert.equal(attempts, 2)
      } else {
        await assert.rejects(prepared.cleanup(), { code })
        assert.equal(attempts, 1)
      }
    })
  }

  test('Windows requires an installed Mexerica.exe with its packaged resources', async (t) => {
    const context = await prepareFixture(t, 'win32')
    const installed = await file(join(context.artifacts, 'Mexerica.exe'))
    await assert.rejects(prepareTarget(installed, context), /missing or inaccessible/u)
    await file(join(context.artifacts, 'resources', 'app.asar'))
    assert.equal((await prepareTarget(installed, context)).executable, installed)
    for (const name of ['Mexerica-setup.exe', 'Uninstall Mexerica.exe']) {
      const executable = await file(join(context.artifacts, name))
      await assert.rejects(prepareTarget(executable, context), /installed Mexerica.exe/u)
    }
  })

  test('chooses direct AppImage or an extracted AppRun without modifying the original', async (t) => {
    const context = await prepareFixture(t, 'linux', {
      run: async (command, args, { cwd }) => {
        assert.equal(command, image)
        assert.deepEqual(args, ['--appimage-extract'])
        await file(join(cwd, 'squashfs-root', 'AppRun'))
      },
    })
    const image = await file(join(context.artifacts, 'Mexerica.AppImage'))
    assert.equal((await prepareTarget(image, context)).executable, image)
    assert.equal(
      (await prepareTarget(image, { ...context, extractAppImage: true })).executable,
      join(context.root, 'artifact', 'squashfs-root', 'AppRun'),
    )
  })

  test('extracts a Debian package with dpkg-deb and rejects ambiguous executables', async (t) => {
    let ambiguous = false
    const context = await prepareFixture(t, 'linux', {
      run: async (command, args) => {
        assert.equal(command, 'dpkg-deb')
        const artifact = join(context.root, 'artifact')
        assert.deepEqual(args, ['-x', deb, artifact])
        await file(join(artifact, 'opt', 'Mexerica', 'mexerica'))
        if (ambiguous) await file(join(artifact, 'opt', 'mexerica', 'mexerica'))
      },
    })
    const deb = await file(join(context.artifacts, 'Mexerica.deb'))
    assert.equal(
      (await prepareTarget(deb, context)).executable,
      join(context.root, 'artifact', 'opt', 'Mexerica', 'mexerica'),
    )
    // A case-insensitive test filesystem cannot represent these distinct candidates.
    const lower = join(context.root, 'artifact', 'opt', 'mexerica')
    if (await stat(lower).catch(() => null)) return
    ambiguous = true
    await assert.rejects(prepareTarget(deb, context), /exactly one/u)
  })

  test('rejects missing, incompatible or escaping targets', async (t) => {
    const context = await prepareFixture(t, 'linux')
    await assert.rejects(
      prepareTarget(join(context.artifacts, 'missing.AppImage'), context),
      /cannot be resolved/u,
    )
    await assert.rejects(
      prepareTarget(await file(join(context.artifacts, 'app.exe')), context),
      /incompatible/u,
    )
    const deb = await file(join(context.artifacts, 'app.deb'))
    const outside = await file(join(context.artifacts, 'outside', 'mexerica'))
    const run = async (_command, [, , artifact]) => {
      const opt = join(artifact, 'opt')
      await mkdir(opt)
      await symlink(dirname(outside), join(opt, 'Mexerica'), 'junction')
    }
    await assert.rejects(prepareTarget(deb, { ...context, run }), /escapes/u)
  })

  test('the child gets an allowlisted environment with every writable path isolated', async (t) => {
    const root = await directory(t)
    const hostile = {
      PATH: '/bin',
      SystemRoot: 'Windows',
      DISPLAY: ':7',
      HOME: '/personal/home',
      NUPHOS_E2E: '0',
      VITE_DEV_SERVER_URL: 'dev',
      ATLAS_DEV_CDP_PORT: '99',
      ATLAS_DEV_SUFFIX: 'dev',
      ELECTRON_RUN_AS_NODE: '1',
      NODE_OPTIONS: 'debug',
      CODEX_HOME: 'personal',
      HTTPS_PROXY: 'proxy',
      GH_TOKEN: 'secret',
    }
    const before = { ...hostile }
    const { env, profile } = await isolatedEnvironment(root, hostile, 'linux')
    assert.deepEqual(hostile, before)
    assert.equal(env.PATH, '/bin')
    assert.equal(env.SystemRoot, 'Windows')
    assert.equal(env.DISPLAY, ':7')
    assert.equal(env.NUPHOS_E2E, '1')
    assert.equal(env.MEXERICA_SMOKE_HOME, root)
    assert.equal(profile, join(root, 'app-data', 'Mexerica'))
    for (const key of [
      'HOME',
      'USERPROFILE',
      'CFFIXED_USER_HOME',
      'APPDATA',
      'LOCALAPPDATA',
      'XDG_CONFIG_HOME',
      'XDG_DATA_HOME',
      'XDG_CACHE_HOME',
      'XDG_STATE_HOME',
      'TMPDIR',
      'TMP',
      'TEMP',
    ]) {
      assert.ok(env[key].startsWith(root))
      assert.ok((await stat(env[key])).isDirectory())
    }
    for (const key of Object.keys(hostile).slice(5)) assert.equal(env[key], undefined)
  })

  test('two Node subprocesses run the whole CDP smoke concurrently and remove their own roots', async () => {
    const left = runFixture('healthy')
    const right = runFixture('healthy')
    for (const fixture of [left, right]) {
      const result = await fixture.result
      assert.equal(result.code, 0, JSON.stringify(result))
      assert.deepEqual(fixture.actions, [
        'isolated profile confirmed',
        'packaged renderer connected',
        'React login surface mounted',
        'preload IPC healthy',
        'email interaction passed',
        'no critical renderer errors',
        'cleanup complete',
      ])
      await missing(fixture.roots[0])
    }
    assert.notEqual(left.roots[0], right.roots[0])
    assert.notEqual(left.pids[0], right.pids[0])
  })

  test('waits for the reload after the initial load has completed', async () => {
    const { result, roots } = runFixture('initial-load-then-reload')
    const outcome = await result
    assert.equal(outcome.code, 0, JSON.stringify(outcome))
    await missing(roots[0])
  })

  for (const [mode, stage, reason] of [
    ['exit', 'profile-isolation', /exited unexpectedly \(13\)/u],
    ['main-error', null, /main process/u],
    ['main-load', null, /main process/u],
    ['main-rejection', null, /main process/u],
    ['wrong-profile', 'profile-isolation', /unexpected userData/u],
    ['missing-marker', 'profile-isolation', /deadline exceeded/u],
    ['preload-error', null, /could not load its preload/u],
    ['page-error', null, /could not load the packaged page/u],
    ['empty', 'renderer-dom', /deadline exceeded/u],
    ['splash', 'renderer-dom', /deadline exceeded/u],
    ['no-preload', 'preload-ipc', /preload API is unavailable/u],
    ['ipc-rejected', 'preload-ipc', /rejected an IPC call/u],
    ['ipc-hang', 'preload-ipc', /deadline exceeded|timed out/u],
    ['wrong-platform', 'preload-ipc', /wrong platform/u],
    ['wrong-version', 'preload-ipc', /invalid version/u],
    ['unreactive', 'email-interaction', /deadline exceeded/u],
    ['initial-load-only', 'renderer-reload', /deadline exceeded/u],
    ['exception', 'renderer-reload', /Uncaught renderer exception/u],
    ['console', 'renderer-reload', /Renderer console.error/u],
    ['log', 'renderer-reload', /Renderer error log/u],
    ['crashed', 'renderer-reload', /Renderer crashed/u],
    ['disconnect', 'renderer-reload', /disconnected/u],
    ['late-error', 'stability', /Renderer console.error/u],
  ]) {
    test(`fails and cleans up for ${mode}`, async () => {
      const { result, roots } = runFixture(mode, { timeout: 700 })
      const failure = await result
      assert.equal(failure.code, 1, JSON.stringify(failure))
      if (stage) assert.equal(failure.stage, stage, JSON.stringify(failure))
      assert.match(failure.reason, reason)
      assert.equal(failure.cleanup, 'complete')
      await missing(roots[0])
    })
  }

  test('spawn failure is reported and cleaned up', async () => {
    let temp
    const result = await runFixture('unused', {
      prepare: async (_target, { root }) => {
        temp = root
        return { executable: join(root, 'absent-executable'), args: [], cleanup: async () => {} }
      },
    }).result
    assert.equal(result.code, 1)
    assert.match(result.reason, /Could not start packaged executable \(ENOENT\)/u)
    await missing(temp)
  })

  test('confirmed bind conflicts get at most two fresh attempts', async () => {
    const fixture = runFixture('conflict')
    const result = await fixture.result
    assert.equal(result.code, 1)
    assert.match(result.reason, /port was already in use/u)
    assert.equal(new Set(fixture.pids).size, 3)
    await missing(fixture.roots[0])
  })

  test('FUSE failure retries using a prepared extraction', async () => {
    let root
    const modes = []
    const fixture = runFixture('unused', {
      prepare: async (_target, context) => {
        root = context.root
        const mode = context.extractAppImage ? 'healthy' : 'fuse'
        modes.push(mode)
        return {
          executable: context.extractAppImage ? '/fixture/AppRun' : '/fixture/Mexerica.AppImage',
          args: [FILE, '--fake-desktop', mode],
          cleanup: async () => {},
        }
      },
      start: (_executable, ...args) => spawn(process.execPath, ...args),
    })
    const result = await fixture.result
    assert.equal(result.code, 0, JSON.stringify(result))
    assert.deepEqual(modes, ['fuse', 'healthy'])
    await missing(root)
  })

  test(
    'interruption cleans up the process and only signals its own POSIX group',
    { skip: process.platform === 'win32' },
    async () => {
      const signals = []
      const before = process.listenerCount('SIGTERM')
      const fixture = runFixture('hang', {
        kill: (pid, signal) => {
          signals.push([pid, signal])
          process.kill(pid, signal)
        },
      })
      try {
        while (!fixture.pids.length) await delay(10)
        process.emit('SIGTERM')
        const result = await fixture.result
        assert.equal(result.code, 143)
        assert.equal(result.cleanup, 'complete')
        assert.deepEqual(signals, [
          [-fixture.pids[0], 'SIGTERM'],
          [-fixture.pids[0], 'SIGKILL'],
        ])
        await missing(fixture.roots[0])
      } finally {
        await fixture.result
      }
      assert.equal(process.listenerCount('SIGTERM'), before)
    },
  )

  for (const action of ['detach', 'remove']) {
    test(`a failed ${action} fails the smoke and retains its root`, async (t) => {
      let root
      let removed = false
      const fixture = runFixture('healthy', {
        async prepare(_target, context) {
          root = context.root
          t.after(() => rm(root, { recursive: true, force: true }))
          return {
            executable: process.execPath,
            args: [FILE, '--fake-desktop', 'healthy'],
            async cleanup() {
              if (action === 'detach') throw new Error('hdiutil failure fixture')
            },
          }
        },
        remove: async () => {
          removed = true
          throw new Error('EBUSY')
        },
      })
      const result = await fixture.result
      assert.equal(result.code, 1, JSON.stringify(result))
      assert.equal(result.stage, 'cleanup')
      assert.match(result.cleanup, /incomplete/u)
      assert.equal(removed, action === 'remove')
      assert.ok((await stat(root)).isDirectory())
    })
  }

  test('Windows taskkill limits graceful and forced cleanup to the child PID and its tree', async () => {
    const child = Object.assign(new EventEmitter(), {
      pid: 517,
      exitCode: null,
      signalCode: null,
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    })
    const calls = []
    const result = await runFixture('unused', {
      platform: 'win32',
      start: () => {
        setImmediate(() => child.stdout.end('[user-data] using C:/unexpected\n'))
        return child
      },
      taskkill: async (command, args, options) => {
        assert.match(command, /taskkill\.exe$/u)
        assert.equal(options.shell, false)
        calls.push(args)
        if (calls.length === 1) throw new Error('graceful taskkill failed')
        child.exitCode = 1
        child.stderr.end()
        child.emit('close', 1)
      },
    }).result
    assert.equal(result.code, 1)
    assert.equal(result.cleanup, 'complete')
    assert.deepEqual(calls, [
      ['/PID', '517', '/T'],
      ['/PID', '517', '/T', '/F'],
    ])
  })

  test('network errors remain failures for both remote and app resources', () => {
    for (const url of ['https://external.invalid', 'app://./chunk.js']) {
      assert.equal(
        criticalRendererError({
          method: 'Log.entryAdded',
          params: {
            entry: { level: 'error', source: 'network', url, text: 'net::ERR_CONNECTION_REFUSED' },
          },
        }),
        'Renderer error log',
      )
    }
    assert.equal(
      criticalRendererError({
        method: 'Log.entryAdded',
        params: {
          entry: { level: 'warning', source: 'network' },
        },
      }),
      undefined,
    )
  })

  test('CLI rejects extra Chromium flags and invalid timeout arguments', () => {
    for (const args of [
      [],
      ['artifact', '--no-sandbox'],
      ['artifact', '--timeout-ms=0'],
      ['artifact', '--timeout-ms=45000', '--flag'],
    ]) {
      assert.equal(spawnSync(process.execPath, [CLI, ...args]).status, 2)
    }
  })
}
