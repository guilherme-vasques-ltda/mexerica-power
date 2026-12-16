// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import type { BrowserBinding } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createBrowserSupervisor } from './browser-supervisor.ts'

const grant = {
  deviceId: 'desk',
  userId: 'person',
  conversationId: 'chat',
  sessionId: 'session',
  generation: 1,
  mode: 'act',
} as const
const browser: BrowserBinding = {
  target_id: 'target',
  tab_id: 'tab',
  url: 'https://example.test/',
  origin: 'https://example.test',
  mutation_allowed: true,
  profile: { authenticated: true, authorizationId: 'specific-consent' },
}

test('Browser requires an exact live tab and consent and cleans the owned process and profile after driver SIGKILL', async () => {
  let profile = ''
  let driver: ChildProcess | undefined
  let chrome: ChildProcess | undefined
  let driverExited: Promise<unknown[]> | undefined
  let chromeExited: Promise<unknown[]> | undefined
  let consent = false
  let bound = browser
  let livePort = 38915
  const abort = new AbortController()
  const supervisor = createBrowserSupervisor({
    current: () => true,
    hasProfileConsent: () => consent,
    attachment: (pid) => ({ pid, windowId: 1, method: 'exact', browser: bound }),
    prove: (root, pid, owner) =>
      root === profile.slice(0, -'/isolated'.length) && pid === chrome?.pid && owner === driver?.pid
        ? { profile, port: livePort, socketPath: '/devtools/browser/abcdef' }
        : null,
    inspect: async () =>
      chrome?.pid && chrome.exitCode === null && chrome.signalCode === null
        ? [
            {
              pid: chrome.pid,
              parent: driver?.pid ?? 0,
              command: 'Google Chrome --user-data-dir=' + profile,
            },
          ]
        : [],
    driver: (root) => {
      profile = join(root, 'isolated')
      const runtime = spawn(process.execPath, ['-e', 'setInterval(() => {}, 400)'], {
        stdio: 'ignore',
      })

      driver = runtime
      driverExited = once(runtime, 'exit')

      return {
        pid: runtime.pid!,
        alive: () => runtime.exitCode === null && runtime.signalCode === null,
        prepare: async (request) => {
          assert.deepEqual(request.profile, { mode: 'isolated_new' })
          await mkdir(profile)
          chrome = spawn(process.execPath, ['-e', 'setInterval(() => {}, 400)'], {
            stdio: 'ignore',
          })
          chromeExited = once(chrome, 'exit')

          return {
            status: 'ok',
            prepared_pid: chrome.pid,
            endpoint_ownership: { method: 'spawned_by_driver', owner_pid: chrome.pid! },
          }
        },
        retire: async () => {
          if (runtime.exitCode === null && runtime.signalCode === null) runtime.kill('SIGKILL')
          await driverExited

          return true
        },
      }
    },
  })

  try {
    assert.equal(await supervisor.start(grant, browser.origin, abort.signal), true)
    await access(profile)
    assert.equal(supervisor.allows(browser, grant, 1), false)
    consent = true
    assert.equal(supervisor.allows(browser, grant, 1), true)
    assert.equal(supervisor.allows(browser, grant, 2), false)
    livePort++
    assert.equal(supervisor.allows(browser, grant, 1), false)
    livePort--
    assert.equal(supervisor.allows(browser, grant, 1), true)
    assert.equal(supervisor.allows({ ...browser, tab_id: 'other' }, grant), false)
    assert.equal(supervisor.allows(browser, { ...grant, generation: 2 }), false)
    bound = { ...browser, origin: 'https://other.test', url: 'https://other.test/' }
    assert.equal(supervisor.allows(bound, grant, 1), false)
    assert.ok(driver && chrome)
    driver.kill('SIGKILL')
    assert.deepEqual(await driverExited, [null, 'SIGKILL'])
    assert.equal(chrome.signalCode, null)
    assert.equal(supervisor.allows(browser, grant, 1), false)
    abort.abort()
    assert.equal(await supervisor.interrupt(), true)
    assert.deepEqual(await chromeExited, [null, 'SIGKILL'])
    await assert.rejects(access(profile), { code: 'ENOENT' })
  } finally {
    await supervisor.interrupt()
  }
})
