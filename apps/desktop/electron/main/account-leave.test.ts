import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { registerHooks } from 'node:module'
import { afterEach, mock, test } from 'node:test'

// account-leave.ts is written for the bundler: its imports name no extension.
registerHooks({
  resolve: (specifier, context, next) =>
    /^\.{1,2}\/[^.]+$/u.test(specifier.replace(/^(\.\.\/)+/u, './'))
      ? next(`${specifier}.ts`, context)
      : next(specifier, context),
})

/** A window whose page refuses to close while `busy`. */
class Page extends EventEmitter {
  busy = false
  answers = true
  reloads = 0
  raised = 0
  sent: string[] = []
  url = 'app://index.html'
  webContents = this
  isDestroyed = () => false
  isMinimized = () => false
  isVisible = () => true
  getURL = () => this.url
  focus() {
    this.raised += 1
  }
  send(channel: string) {
    this.sent.push(channel)
  }
  executeJavaScript(): Promise<unknown> {
    return this.answers ? Promise.resolve(!this.busy) : new Promise(() => {})
  }
  reload() {
    if (this.busy) this.emit('will-prevent-unload')
    else {
      this.reloads += 1
      this.emit('did-navigate')
    }
  }
}

let windows: Page[] = []

mock.module('electron', { namedExports: { BrowserWindow: { getAllWindows: () => windows } } })
mock.module('../analytics.ts', { namedExports: { resetAnalyticsUser: () => {} } })
mock.module('../auth/config.ts', { namedExports: { commitConfigIf: () => Promise.resolve() } })
mock.module('../k8s.ts', { namedExports: { stopAllPortForwards: () => {} } })
mock.module('../mexerica/notice-silence.ts', { namedExports: { forgetNoticeSilence: () => {} } })
mock.module('../pod-exec.ts', { namedExports: { closeAllPodExecSessions: () => {} } })
mock.module('../terminal.ts', { namedExports: { closeAllSshSessions: () => {} } })

const { mayLeaveAccount, reloadWindows } = await import('./account-leave.ts')
const { authSession } = await import('../auth-session.ts')

afterEach(() => authSession.set(null, null))

test('an account change waits while any window has work not saved, which comes to the front', async () => {
  windows = [new Page(), new Page()]
  assert.equal(await mayLeaveAccount(), true)
  windows[1]!.busy = true
  assert.equal(await mayLeaveAccount(), false)
  assert.deepEqual(
    windows.map(({ raised, reloads }) => [raised, reloads]),
    [
      [0, 0],
      [1, 0],
    ],
  )
})

test('a window with no page, or one that never answers, does not hold it', async (t) => {
  const [blank, stuck] = [new Page(), new Page()]

  blank.url = ''
  blank.busy = true
  stuck.answers = false
  windows = [blank, stuck]
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const answer = mayLeaveAccount()

  t.mock.timers.tick(2_000)
  assert.equal(await answer, true)
})

test('a page that refuses to reload stays with nobody signed in, and is told of another account', () => {
  const page = new Page()

  windows = [page]
  page.busy = true
  reloadWindows()
  assert.deepEqual(page.sent, [])
  authSession.set('token-b', 'bia')
  reloadWindows()
  assert.deepEqual(page.sent, ['account:left'])
})

test('a page that reloaded is not told of it when it is closed later', () => {
  const page = new Page()

  windows = [page]
  authSession.set('token-b', 'bia')
  reloadWindows()
  assert.equal(page.reloads, 1)
  page.emit('will-prevent-unload')
  assert.deepEqual(page.sent, [])
})
