import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mock, test } from 'node:test'

import type { WebContents } from 'electron'

test('the Mac item opens the indicated question and clears on account change or logout', async () => {
  const app = new EventEmitter()
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleState: () => 'active' })
  const sender = new EventEmitter()
  const workspace = { isDestroyed: () => false, webContents: sender }
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const focused: unknown[] = []
  const trays: FakeTray[] = []
  let owner = 'user@https://workspace.example'
  let accountChanged: (next: string, prev: string) => void = () => {}

  class FakeTray extends EventEmitter {
    tooltip = ''
    title = ''
    removed = false
    constructor() {
      super()
      trays.push(this)
    }
    setToolTip(value: string) {
      this.tooltip = value
    }
    setTitle(value: string) {
      this.title = value
    }
    destroy() {
      this.removed = true
    }
  }

  mock.module('electron', {
    namedExports: {
      app,
      nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
      powerMonitor,
      Tray: FakeTray,
    },
  })
  mock.module('../windows.ts', {
    namedExports: {
      focusedAppWindow: () => workspace,
      isWorkspaceHost: (value: unknown) => value === sender,
    },
  })
  mock.module('../account-leave-core.ts', { namedExports: { accountOf: (value: string) => value } })
  mock.module('../../auth-session.ts', {
    namedExports: {
      authSession: {
        context: () => owner,
        subscribe: (fn: typeof accountChanged) => {
          accountChanged = fn
        },
      },
    },
  })
  mock.module('./app-icon.ts', {
    namedExports: {
      appIconPath: () => 'icon.png',
      readAppIcon: () => 'mexerica',
      onAppIconApplied: () => {},
    },
  })
  mock.module('../i18n-electron.ts', { namedExports: { onMainLocaleChange: () => {} } })
  mock.module('../../agent/notify.ts', {
    namedExports: {
      focusAgentNotification: (_win: unknown, value: unknown) => focused.push(value),
    },
  })

  const { installQuestionIndicator, setQuestionIndicator } = await import('./question-indicator.ts')
  const publish = (value: unknown) => setQuestionIndicator(sender as unknown as WebContents, value)
  const question = { count: 1, owner, teamId: 'team', sessionId: 'chat', questionId: 'question' }

  try {
    Object.defineProperty(process, 'platform', { ...platform, value: 'linux' })
    installQuestionIndicator()
    publish(question)
    assert.equal(trays.length, 0)

    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    installQuestionIndicator()
    powerMonitor.emit('lock-screen')
    publish(question)
    assert.equal(trays.length, 0)

    powerMonitor.emit('unlock-screen')
    publish({ ...question, title: 'Private question' })
    const tray = trays.at(-1)!

    assert.equal(tray.title, '1')
    assert.equal(tray.tooltip, '1 question waiting for you')
    tray.emit('click')
    assert.deepEqual(focused, [
      {
        owner,
        teamId: 'team',
        sessionId: 'chat',
        target: { kind: 'question', toolCallId: 'question' },
      },
    ])

    publish(null)
    assert.equal(tray.removed, true)
    publish(question)
    powerMonitor.emit('lock-screen')
    assert.equal(trays.at(-1)?.removed, true)
    publish(question)
    assert.equal(trays.length, 2)

    powerMonitor.emit('unlock-screen')
    publish(question)
    assert.equal(trays.length, 3)
    const prev = owner

    owner = 'someone-else@https://workspace.example'
    accountChanged(owner, prev)
    assert.equal(trays.at(-1)?.removed, true)
    trays.at(-1)?.emit('click')
    publish(question)
    assert.equal(focused.length, 1)
    assert.equal(trays.length, 3)
  } finally {
    app.emit('before-quit')
    Object.defineProperty(process, 'platform', platform)
  }
})
