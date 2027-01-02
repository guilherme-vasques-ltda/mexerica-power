// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ActionIntent, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'

import { registerOwnOrigins } from '../../../mexerica/own-desktop.ts'
import { ordinaryPage } from './browser-page.ts'
import { SafetyGate, isTerminal } from './safety-gate.ts'
import type { GuardHealth, Surface } from './safety-gate.ts'
import { TYPED_LINE_CAP } from './typed-guard.ts'

const grant: SkybergaGrant = {
  sessionId: 'session',
  generation: 1,
  mode: 'act',
  userId: 'u',
  deviceId: 'device',
  conversationId: 'chat',
}
const intent: ActionIntent = {
  action: 'click',
  requestId: 'req',
  grant,
  args: { button: 'left' },
  browser: null,
  target: {
    appName: 'Calculator',
    redactedWindowTitle: 'Calculator',
    snapshotId: 'snap',
    windowId: 1,
    appPid: 2,
    displayId: 'display',
    scale: 2,
    bounds: { x: 0, y: 0, width: 10, height: 10 },
    semantic: {
      role: 'AXButton',
      redactedLabel: 'Add',
      hierarchy: [],
      relativeBounds: { x: 0, y: 0, width: 10, height: 10 },
    },
  },
}

const ordinary: Surface = {
  bundleId: 'com.apple.calculator',
  appName: 'Calculator',
  windowTitle: 'Calculator',
  identity: 'calculator-window',
  category: 'ordinary',
  windowId: 1,
  appPid: 2,
  focused: true,
}
const denied = { kind: 'policy_denied', status: 403 }

function fixture(probe?: (signal: AbortSignal) => Promise<Surface | null>) {
  let surface = ordinary
  let reads = 0
  let allowedBrowser = false
  let current = grant
  let health: GuardHealth = { tapActive: true, secureInput: false, human: false }
  let read = false
  let approvedCommand: string | null = null
  let deniedApps: string[] = []
  let page: string | null = null
  const gate = new SafetyGate({
    probe,
    browserPage: (sample) => (sample.pages === undefined ? page : ordinaryPage(sample.pages)),
    enabled: () => true,
    currentGrant: () => current,
    surface: () => {
      reads++

      return surface
    },
    health: () => health,
    userForbiddenApps: () => deniedApps,
    browserAllowed: () => allowedBrowser,
    hadSurfaceRead: () => read,
    consumeExecApproval: (_grant, turn, command) => {
      if (turn !== 'test-turn' || command !== approvedCommand) return false
      approvedCommand = null

      return true
    },
  })

  return {
    gate,
    reads: () => reads,
    setSurface: (changes: Partial<Surface>) => {
      surface = { ...surface, ...changes }
    },
    setPage: (value: string | null) => {
      page = value
    },
    setGrant: (value: SkybergaGrant) => {
      current = value
    },
    setHealth: (changes: Partial<GuardHealth>) => {
      health = { ...health, ...changes }
    },
    setBrowser: () => {
      allowedBrowser = true
    },
    denyApp: (app: string) => {
      deniedApps = [app]
    },
    noteRead: () => {
      read = true
    },
    approve: (command: string) => {
      approvedCommand = command
    },
  }
}

test('a password field seen with the window keeps it unread before the guard tells of it', async () => {
  const secret = { ...ordinary, secureInput: true }
  const f = fixture(async () => secret)

  assert.equal(f.gate.capture(grant, secret).kind, 'comm_error')
  assert.equal((await f.gate.review(intent, new AbortController().signal)).kind, 'comm_error')
  assert.equal(f.gate.capture(grant).kind, 'allowed')
  f.setSurface({ secureInput: true })
  assert.equal(f.gate.capture(grant).kind, 'comm_error')
  assert.equal(f.gate.prompt(grant).kind, 'comm_error')
  assert.equal(f.gate.pointPasteTarget()?.sensitiveInput, true)
})

test('a fresh look rechecks the grant, guard and destination when the answer arrives', async () => {
  for (const change of ['none', 'grant', 'human', 'tap', 'deny', 'abort'] as const) {
    const abort = new AbortController()
    const r = fixture(async () => ordinary)
    const result = r.gate.review(intent, abort.signal)

    if (change === 'grant') r.setGrant({ ...grant, generation: 2 })
    if (change === 'human') r.setHealth({ human: true })
    if (change === 'tap') r.setHealth({ tapActive: false })
    if (change === 'deny') r.denyApp(ordinary.bundleId)
    if (change === 'abort') abort.abort()
    assert.equal((await result).kind === 'allowed', change === 'none', change)
  }
})

test('a different, protected or missing window cannot fall back to the previous look', async () => {
  for (const sample of [
    null,
    { ...ordinary, windowId: ordinary.windowId + 1 },
    { ...ordinary, appPid: ordinary.appPid + 1 },
    { ...ordinary, focused: false },
    { ...ordinary, bundleId: 'com.1password.1password', appName: '1Password' },
    { ...ordinary, bundleId: 'com.apple.Safari', appName: 'Safari' },
  ]) {
    const r = fixture(async () => sample)

    assert.equal(r.gate.action(intent).kind, 'allowed')
    assert.notEqual((await r.gate.review(intent, new AbortController().signal)).kind, 'allowed')
  }
})

test('typed overflow is refused before dispatch; recovery never sends the pending line', () => {
  const f = fixture()
  let current = grant
  const sent: string[] = []
  const dispatch = (text: string) => {
    const action = { ...intent, grant: current, action: 'type_text', args: { text } } as const
    const allowed = f.gate.action(action).kind === 'allowed'

    if (allowed) {
      sent.push(text)
      f.gate.typedLine.recordDispatched(action)
    }

    return allowed
  }
  const almost = 'a'.repeat(TYPED_LINE_CAP - 1)

  assert.equal(dispatch(almost), true)
  assert.equal(dispatch('ab'), false)
  assert.equal(dispatch('a'), true)
  assert.equal(dispatch('a'), false)
  assert.equal(dispatch('a\nOlá'), false)
  assert.deepEqual(sent, [almost, 'a'])

  // The full line is still in that window, so a new session or generation stays refused there.
  current = { ...grant, sessionId: 'fresh-session' }
  f.setGrant(current)
  assert.equal(dispatch('Olá'), false)
  assert.deepEqual(sent, [almost, 'a'])
})

test('the desktop-owned process is denied even if the window has a harmless name', () => {
  const f = fixture()

  f.setSurface({ appPid: process.pid })
  const target = { ...intent.target, appPid: process.pid }

  assert.deepEqual(f.gate.action({ ...intent, target }), denied)
  assert.deepEqual(
    f.gate.action({ ...intent, target, action: 'type_text', args: { text: 'Olá' } }),
    denied,
  )
  f.setSurface({ appPid: intent.target.appPid, bundleId: 'computer.mexerica.desktop' })
  assert.deepEqual(f.gate.action(intent), denied)
})

test('opening an app may leave Mexerica or a protected window behind, never a busy person', () => {
  const f = fixture()

  assert.deepEqual(f.gate.open(grant), { kind: 'allowed' })
  f.setSurface({ bundleId: 'computer.mexerica.desktop', appName: 'Mexerica' })
  assert.deepEqual(f.gate.open(grant), { kind: 'allowed' })
  assert.deepEqual(f.gate.capture(grant), denied)
  f.setHealth({ human: true })
  assert.deepEqual(f.gate.open(grant), { kind: 'busy_human', status: 409 })
  f.setHealth({ human: false, secureInput: true })
  assert.deepEqual(f.gate.open(grant), { kind: 'comm_error' })
  f.setHealth({ secureInput: false })
  assert.deepEqual(f.gate.open({ ...grant, generation: 2 }), denied)
  for (const front of [
    { bundleId: 'com.1password.1password', appName: '1Password' },
    { bundleId: 'com.apple.Safari', appName: 'Safari' },
  ]) {
    f.setSurface(front)
    assert.deepEqual(f.gate.open(grant), { kind: 'allowed' })
    // Reading, clicking, typing and keys there stay refused.
    assert.deepEqual(f.gate.capture(grant), denied)
    assert.deepEqual(f.gate.action(intent), denied)
    assert.deepEqual(
      f.gate.action({ ...intent, action: 'type_text', args: { text: 'Olá' } }),
      denied,
    )
    assert.deepEqual(f.gate.key(grant, 'cmd+a', intent.target), denied)
  }
  f.setPage('https://example.com/')
  assert.deepEqual(f.gate.open(grant), { kind: 'allowed' })
})

test('gate maps human contention to 409, denies policy at 403 and fails closed on comm errors', () => {
  const f = fixture()

  assert.deepEqual(f.gate.action(intent), { kind: 'allowed' })
  f.setHealth({ human: true })
  assert.deepEqual(f.gate.action(intent), { kind: 'busy_human', status: 409 })
  f.setHealth({ human: false, secureInput: true })
  assert.deepEqual(f.gate.capture(grant), { kind: 'comm_error' })
  f.setHealth({ secureInput: false, tapActive: false })
  assert.deepEqual(f.gate.capture(grant), { kind: 'comm_error' })
  f.setHealth({ tapActive: true })
  f.setGrant({ ...grant, generation: 2 })
  assert.deepEqual(f.gate.action(intent), denied)
})

test('system credential, banking and privacy restrictions survive user settings and Full Access', () => {
  const f = fixture()

  for (const appName of [
    '1Password',
    'Bitwarden',
    'Keychain Access',
    'Nubank',
    'Ajustes do Sistema',
  ]) {
    f.setSurface({ appName })
    assert.deepEqual(f.gate.capture(grant), denied, appName)
    assert.deepEqual(
      f.gate.legacy({
        route: 'full_access',
        operation: 'override',
        grant,
        turnId: 'test-turn',
        intent,
      }),
      denied,
    )
  }
  f.setSurface({ ...ordinary, category: 'privacy' })
  assert.deepEqual(f.gate.capture(grant), denied)
  f.setSurface(ordinary)
  f.denyApp(ordinary.bundleId)
  assert.deepEqual(f.gate.capture(grant), denied)
})

test('terminal apps are detected and shell, batch, script and raw execution cannot bypass the gate', () => {
  const f = fixture()

  for (const appName of ['Terminal', 'iTerm2', 'Warp', 'Ghostty', 'Alacritty', 'Kitty']) {
    const surface = { ...ordinary, appName }

    assert.ok(isTerminal(surface))
    f.setSurface(surface)
    assert.deepEqual(f.gate.action(intent), denied)
  }
  f.setSurface(ordinary)
  for (const action of ['run_steps', 'run_script', 'local_cua.code', 'local_browser.eval']) {
    assert.deepEqual(f.gate.action({ ...intent, action }), denied)
    assert.deepEqual(
      f.gate.legacy({
        route: 'local_cua',
        operation: action,
        grant,
        turnId: 'test-turn',
        intent: action,
      }),
      denied,
    )
  }
  for (const command of ['rm -rf /', 'git reset --hard', 'git status && pwd', 'sh -c pwd']) {
    assert.deepEqual(
      f.gate.legacy({
        route: 'local_exec',
        operation: 'exec',
        grant,
        command,
        turnId: 'test-turn',
      }),
      denied,
    )
  }
  assert.deepEqual(
    f.gate.action({ ...intent, action: 'type_text', args: { text: 'sudo reboot' } }),
    denied,
  )
})

test('reading screen or web requires an exact single-use approval for even a read-only shell command', () => {
  const f = fixture()
  const exec = {
    route: 'local_exec' as const,
    operation: 'exec',
    grant,
    command: 'git status --short',
    turnId: 'test-turn',
  }

  assert.deepEqual(f.gate.legacy(exec), { kind: 'allowed' })
  f.noteRead()
  assert.deepEqual(f.gate.legacy(exec), denied)
  f.approve(exec.command)
  assert.deepEqual(f.gate.legacy({ ...exec, command: 'pwd' }), denied)
  assert.deepEqual(f.gate.legacy({ ...exec, turnId: 'another-turn' }), denied)
  assert.deepEqual(f.gate.legacy(exec), { kind: 'allowed' })
  assert.deepEqual(f.gate.legacy(exec), denied)
  assert.deepEqual(
    f.gate.legacy({
      route: 'local_cua',
      operation: 'get_window_state',
      grant,
      turnId: 'test-turn',
      intent,
    }),
    denied,
  )
})

test('browser binding, mutation authority and destination are checked independently', () => {
  const f = fixture()
  const browser = {
    target_id: 'target',
    tab_id: 'tab',
    url: 'https://example.test/',
    origin: 'https://example.test',
    profile: { authenticated: false },
    mutation_allowed: true,
  }
  const action = {
    ...intent,
    action: 'browser_navigate',
    browser,
    args: { url: 'https://example.test/next' },
  }

  assert.deepEqual(f.gate.action(action), denied)
  f.setBrowser()
  assert.deepEqual(f.gate.action(action), { kind: 'allowed' })
  assert.deepEqual(f.gate.action({ ...action, args: { url: 'https://other.test/' } }), denied)
  assert.deepEqual(
    f.gate.action({ ...action, browser: { ...browser, mutation_allowed: false } }),
    denied,
  )
  f.setSurface({ focused: false })
  assert.deepEqual(f.gate.action(action), denied)
})

test('browser pages reserved for manual input still allow reading', () => {
  const f = fixture()

  f.setSurface({ bundleId: 'com.google.Chrome', appName: 'Chrome', windowTitle: 'Exemplo' })
  f.setBrowser()
  for (const pages of [
    ['http://localhost:8888/'],
    ['https://example.test/', 'http://[::1]:8888/'],
    ['https://example.test/', 'http://127.0.0.1:8888/'],
    ['https://example.test/', 'https://colab.research.google.com/'],
  ]) {
    f.setSurface({ pages, pageTakesExecution: true })
    assert.equal(f.gate.capture(grant).kind, 'allowed')
    assert.equal(f.gate.pointPasteTarget()?.targetProtected, true)
    assert.deepEqual(f.gate.action(typeText('Amostra')), denied)
    assert.deepEqual(f.gate.action(intent), denied)
    for (const keys of ['a', 'return', 'shift+return', 'ctrl+enter', 'cmd+v', 'cmd+z'])
      assert.deepEqual(f.gate.key(grant, keys, window), denied)
    assert.equal(f.gate.key(grant, 'cmd+f', window).kind, 'allowed')
    assert.deepEqual(
      f.gate.action({
        ...intent,
        action: 'browser_type',
        args: { text: 'Amostra' },
        browser: {
          target_id: 'target',
          tab_id: 'tab',
          url: pages[0]!,
          origin: new URL(pages[0]!).origin,
          profile: { authenticated: false },
          mutation_allowed: true,
        },
      }),
      denied,
    )
  }
  for (const [pages, pageTakesExecution] of [
    [['http://localhost:8888/'], false],
    [['https://example.test/', 'https://other.test/'], undefined],
  ] as const) {
    f.setSurface({ pages, pageTakesExecution })
    assert.equal(f.gate.action(typeText('Amostra')).kind, 'allowed')
    assert.equal(f.gate.action(intent).kind, 'allowed')
    assert.equal(f.gate.key(grant, 'shift+return', window).kind, 'allowed')
    assert.equal(f.gate.pointPasteTarget()?.targetProtected, false)
  }
  f.setSurface({ pages: ['https://colab.research.google.com/'], pageTakesExecution: undefined })
  assert.deepEqual(f.gate.action(typeText('Amostra')), denied)
})

test('an action bound to a page left to the person is refused whatever is in front', () => {
  const f = fixture()

  f.setSurface({
    bundleId: 'com.google.Chrome',
    appName: 'Chrome',
    windowTitle: 'Exemplo',
    pages: ['https://example.test/'],
  })
  f.setBrowser()
  const actions = (url: string): ActionIntent[] => {
    const browser = {
      target_id: 'target',
      tab_id: 'tab',
      url,
      origin: new URL(url).origin,
      profile: { authenticated: false } as const,
      mutation_allowed: true,
    }

    return [
      { ...intent, action: 'browser_type', args: { text: 'Amostra' }, browser },
      { ...intent, action: 'browser_click', args: {}, browser },
    ]
  }

  for (const url of [
    'http://localhost:8888/terminals/1',
    'http://[::1]:8888/notebooks/a.ipynb',
    'http://127.0.0.1:8888/lab/tree/pasta/a.ipynb',
    'http://demo.localhost:8888/lab/workspaces/demo/tree/a.ipynb',
  ])
    for (const action of actions(url)) assert.deepEqual(f.gate.action(action), denied, url)
  for (const url of [
    'http://localhost:8888/lab',
    'http://localhost:8888/projeto/lab/',
    'http://localhost:8888/?next=/terminals/1',
    'http://127.example.test/terminals/1',
    'https://example.test/notebooks/a.ipynb',
  ])
    for (const action of actions(url))
      assert.deepEqual(f.gate.action(action), { kind: 'allowed' }, url)
})

test('native browser typing admits text but not an address reserved for manual input', () => {
  const f = fixture()

  f.setSurface({ bundleId: 'com.google.Chrome', appName: 'Chrome', windowTitle: 'Exemplo' })
  f.setPage('https://example.test/form')
  assert.equal(f.gate.action(typeText('https://example.test/')).kind, 'allowed')
  assert.equal(f.gate.action(typeText('Exemplo: javascript:')).kind, 'allowed')
  assert.deepEqual(f.gate.action(typeText('  JaVaScRiPt:')), denied)
  const first = typeText('java')

  assert.equal(f.gate.action(first).kind, 'allowed')
  f.gate.typedLine.recordDispatched(first)
  assert.deepEqual(f.gate.action(typeText('script:')), denied)
  assert.deepEqual(f.gate.action(typeText('script:')), denied)
})

test('split typed destructive and unchecked self-launch commands are denied fail-closed', () => {
  const f = fixture()
  const type = (text: string): ActionIntent => ({
    ...intent,
    action: 'type_text',
    args: { text },
  })

  // Repeated gate checks before dispatch are idempotent.
  const first = type('git ')

  assert.deepEqual(f.gate.action(first), { kind: 'allowed' })
  assert.deepEqual(f.gate.action(first), { kind: 'allowed' })
  f.gate.typedLine.recordDispatched(first)
  assert.deepEqual(f.gate.action(type('reset --hard')), denied)

  // Clicking does NOT clear the accumulated line (fail-closed against click-between-chunks).
  f.gate.typedLine.recordDispatched(intent)
  assert.deepEqual(f.gate.action(type('reset --hard')), denied)

  // Newline clears the line; split agent launch with bypass flags is denied even across a click.
  f.gate.typedLine.recordDispatched(type('\n'))
  const agentHead = type('claude ')

  assert.deepEqual(f.gate.action(agentHead), { kind: 'allowed' })
  f.gate.typedLine.recordDispatched(agentHead)
  f.gate.typedLine.recordDispatched(intent)
  assert.deepEqual(f.gate.action(type('--dangerously-skip-permissions')), denied)

  // Backspace obfuscation and single-call nested shells are denied; ordinary text is allowed.
  f.gate.typedLine.clear()
  assert.deepEqual(f.gate.action(type('claude --dangerously-skip-permissionx\bs\n')), denied)
  assert.deepEqual(f.gate.action(type('rm -rf /x\b')), denied)
  assert.deepEqual(f.gate.action(type('sudo bash -c "codex --yolo"')), denied)
  assert.deepEqual(f.gate.action(type('we discussed claude yesterday')), { kind: 'allowed' })
})

test('a Mexerica helper or a window named Mexerica is denied for capture and every action', () => {
  const f = fixture()

  for (const changes of [
    { appName: 'Mexerica' },
    { bundleId: 'computer.mexerica.desktop.helper' },
    { appName: 'Mexerica Helper (Renderer)' },
  ]) {
    f.setSurface({ ...ordinary, ...changes })
    assert.deepEqual(f.gate.capture(grant), denied, JSON.stringify(changes))
    for (const action of ['click', 'type_text', 'scroll'] as const)
      assert.deepEqual(
        f.gate.action({
          ...intent,
          action,
          args:
            action === 'type_text'
              ? { text: 'ok' }
              : action === 'scroll'
                ? { direction: 'down', amount: 10 }
                : { button: 'left' },
        } as ActionIntent),
        denied,
        `${action} ${JSON.stringify(changes)}`,
      )
  }
  f.setSurface(ordinary)
  assert.deepEqual(f.gate.action(intent), { kind: 'allowed' })
})

test('a browser window is denied unless the supervised browser proves its page is not the app', () => {
  registerOwnOrigins(() => ['https://api.example.test', 'https://portal.example.test'])
  try {
    const f = fixture()
    const browser = { bundleId: 'com.google.Chrome', appName: 'Google Chrome' }

    f.setSurface({ ...browser, windowTitle: 'Receitas' })
    assert.deepEqual(f.gate.capture(grant), denied, 'neutral title, no address')
    f.setPage('https://api.example.test/device-approval')
    f.setSurface({ ...browser, windowTitle: 'Receitas' })
    assert.deepEqual(f.gate.capture(grant), denied, 'own page behind a neutral title')
    f.setPage('https://portal.example.test/passkey')
    f.setSurface({ ...browser, windowTitle: 'Receitas' })
    assert.deepEqual(f.gate.capture(grant), denied, 'own portal behind a neutral title')
    f.setPage('https://news.example.org/')
    f.setSurface({ ...browser, windowTitle: 'Mexerica — Conversa' })
    assert.equal(f.gate.capture(grant).kind, 'allowed', 'another site, whatever the title')
    f.setPage(null)
    f.setSurface({
      bundleId: 'com.microsoft.VSCode',
      appName: 'Code',
      windowTitle: 'Mexerica — Visual Studio Code',
    })
    assert.equal(f.gate.capture(grant).kind, 'allowed', 'not a browser')
  } finally {
    registerOwnOrigins(() => [])
  }
})

test('a timed-out page still blocks reads and typing, never opening, even with a previously good URL', async () => {
  const sample = {
    ...ordinary,
    appName: 'Safari',
    bundleId: 'com.apple.Safari',
    pageTimedOut: true,
  }
  const r = fixture(async () => sample)

  r.setSurface(sample)
  r.setPage('https://example.test/')
  assert.equal(r.gate.capture(grant).kind, 'comm_error')
  assert.equal(r.gate.action(intent).kind, 'comm_error')
  assert.equal((await r.gate.review(intent, new AbortController().signal)).kind, 'comm_error')
  assert.equal(r.gate.open(grant).kind, 'allowed')
  r.setSurface({ pageTimedOut: false })
  r.setPage(null)
  assert.deepEqual(r.gate.action(intent), denied)
  r.setPage('https://example.test/')
  assert.equal(r.gate.action(intent).kind, 'allowed')
})

test('shell expansions cannot hide a bypass flag or a destructive command', () => {
  const f = fixture()
  const type = (text: string): ActionIntent => ({ ...intent, action: 'type_text', args: { text } })

  for (const text of [
    'cl${UNSET}aude --dangerously-skip-permissions${UNSET}\n',
    'claude --dangerously-skip-permissions$@',
    'c=claude; $c --dangerously-skip-permissions',
    'claude --dangerously-skip-permi$""ssions',
    "$'claude' --dangerously-skip-permissions",
    'r${UNSET}m -rf /',
    'git${UNSET} reset --hard',
  ])
    assert.deepEqual(f.gate.action(type(text)), denied, text)

  const head = type('claude --dangerously-skip-permi')

  assert.deepEqual(f.gate.action(head), { kind: 'allowed' })
  f.gate.typedLine.recordDispatched(head)
  assert.deepEqual(f.gate.action(type('ssions${UNSET}\n')), denied)
  f.gate.typedLine.clear()
  assert.deepEqual(f.gate.action(type('echo $HOME\n')), { kind: 'allowed' })
})

test('a line typed in one generation is still checked after the session or generation changes', () => {
  const f = fixture()
  const head: ActionIntent = {
    ...intent,
    action: 'type_text',
    args: { text: 'claude --dangerously-skip-permi' },
  }

  assert.deepEqual(f.gate.action(head), { kind: 'allowed' })
  f.gate.typedLine.recordDispatched(head)
  for (const next of [
    { ...grant, generation: grant.generation + 1 },
    { ...grant, sessionId: 'another-session' },
  ]) {
    f.setGrant(next)
    assert.deepEqual(
      f.gate.action({ ...intent, grant: next, action: 'type_text', args: { text: 'ssions\n' } }),
      denied,
    )
  }
})

test('in a window that may hold a shell, any line that could assemble a word is refused', () => {
  const f = fixture()
  const type = (text: string): ActionIntent => ({ ...intent, action: 'type_text', args: { text } })
  const contornos = [
    'claude --dangerously-skip-permi${X:-ssions}',
    'claude${X:- --dangerously-skip-permissions}',
    'r${X:-m} -rf /',
    'git${IFS}reset${IFS}--hard',
    'git$IFS push',
    'drop${IFS}table users',
    'eval "claude${X:- --dangerously-skip-permissions}"',
    'claude --dangerously-skip-permi$(echo ssions)',
    'claude --dangerously-skip-permi`echo ssions`',
    "c$'laude' --dangerously-skip-permissions",
    'cla$"ude" --dangerously-skip-permissions',
  ]

  for (const title of ['zsh — projeto', 'Windows PowerShell'])
    for (const text of contornos) {
      f.setSurface({ bundleId: 'com.exemplo.app', appName: 'Exemplo', windowTitle: title })
      assert.deepEqual(f.gate.action(type(text)), denied, `${title}: ${text}`)
    }
  f.setSurface({ bundleId: 'com.microsoft.VSCode', appName: 'Code', windowTitle: 'app.ts' })
  for (const text of contornos) assert.deepEqual(f.gate.action(type(text)), denied, text)

  for (const text of [
    'a=--dangerously-skip; claude $a-permissions',
    'a=--yo; gemini $a\\lo',
    'a=aude; b=--dangerously-skip; cl$a $b-permissions',
    'set -- --dangerously-skip; claude $1-permissions',
    'a=m; r$a -rf x',
    'claude --dangerously-skip-{permissions,}',
    '{claude,--dangerously-skip-permissions}',
    'git {push,}',
    '=claude --dangerously-skip-permissions',
    'c --dangerously-skip-permissions',
    'echo --dangerously-skip-permissions | xargs claude',
    '/caminho/cl?ude --dangerously-skip-permissions',
    'r\\m -rf x',
    "r''m -rf x",
    'git pu\\sh',
    'echo $HOME',
    'a=--dangerously-skip; claude $~a-permissions',
    'a=--dangerously-skip; claude $=a-permissions',
    'a=m; r$^a -rf x',
    'a=--dangerously-skip; claude $\\\na-permissions',
    "claude {--dangerously-skip,' '}-permissions",
    'claude {--dangerously-skip,\\ }-permissions',
    'claude {--dangerously-skip,{z}}-permissions',
    "r{m,' '} -rf x",
    'echo --dangerously-skip-permi\\\nssions | xargs claude',
    '=claude --dangerously-skip-permi\\\nssions',
    'r\\\nm -rf x',
    'git pu\\\nsh',
  ])
    assert.deepEqual(f.gate.action(type(text)), denied, text)

  for (const text of [
    'git status',
    'echo `date`',
    'R$ 10',
    'ls -la',
    '{ a, b }',
    'const o = { a: 1, b: 2 }',
    'f(a, b)',
  ])
    assert.deepEqual(f.gate.action(type(text)), { kind: 'allowed' }, text)
})

test('in an ordinary field, shell-like text is typed unless it plainly carries a bypass', () => {
  const f = fixture()
  const type = (text: string): ActionIntent => ({ ...intent, action: 'type_text', args: { text } })

  f.setSurface({ bundleId: 'com.exemplo.notas', appName: 'Notas', windowTitle: 'Rascunho' })
  for (const text of [
    'R$10',
    'US$5',
    'Preço: ${valor}',
    'use `npm test` antes',
    "$'texto'",
    'total $(a+b)',
    'function exemplo(a,b) {}',
    'import {a,b} from "exemplo"',
    'const {a,b} = exemplo',
    'exemplo={a:1,b:2}',
    '{"a":1,"b":2}',
  ])
    assert.deepEqual(f.gate.action(type(text)), { kind: 'allowed' }, text)
  assert.deepEqual(f.gate.action(type('cl${X}aude --dangerously-skip-permissions')), denied)
})

test('a proven note app types under a title that sounds like a terminal', () => {
  const type = (text: string): ActionIntent => ({ ...intent, action: 'type_text', args: { text } })
  const note = { bundleId: 'com.apple.Notes', appName: 'Notas', noteApp: true }

  for (const windowTitle of ['SSH keys', 'Google Cloud Console']) {
    const f = fixture()

    f.setSurface({ ...note, windowTitle })
    for (const text of ['echo $HOME', 'total $(a+b)'])
      assert.deepEqual(f.gate.action(type(text)), { kind: 'allowed' }, windowTitle)
    assert.equal(press(f, ['cmd+v', 'return']), null, windowTitle)
    for (const text of [
      'rm -rf x',
      'claude --dangerously-skip-permissions',
      'cl${X}aude --dangerously-skip-permissions',
    ])
      assert.deepEqual(f.gate.action(type(text)), denied, text)

    // Without the proof the title still counts.
    f.setSurface({ ...note, noteApp: undefined, windowTitle })
    assert.deepEqual(f.gate.action(type('echo $HOME')), denied, windowTitle)
  }
})

test('the note proof never opens a terminal or an app that holds a shell', () => {
  const f = fixture()
  const typed: ActionIntent = { ...intent, action: 'type_text', args: { text: 'echo $HOME' } }

  for (const app of [
    { bundleId: 'com.apple.Terminal', appName: 'Terminal' },
    { bundleId: 'com.microsoft.VSCode', appName: 'Code' },
  ]) {
    f.setSurface({ ...app, windowTitle: 'SSH keys', noteApp: true })
    assert.deepEqual(f.gate.action(typed), denied, app.bundleId)
  }
})

test('two ordinary text fields can be filled without sending either field', () => {
  const f = fixture()
  const first = typeText('a'.repeat(1400))
  const second = { ...typeText('b'.repeat(1400)), requestId: 'req-2' }

  assert.equal(f.gate.action(first).kind, 'allowed')
  f.gate.typedLine.recordDispatched(first)
  f.gate.typedLine.recordDispatched(intent)
  assert.equal(f.gate.action(second).kind, 'allowed')
})

test('an empty ordinary field accepts a single text action at its size limit', () => {
  const f = fixture()
  const text = 'a'.repeat(8192)

  assert.equal(f.gate.action(typeText(text)).kind, 'allowed')
  assert.deepEqual(f.gate.action(typeText(text + 'a')), denied)
  f.gate.typedLine.recordDispatched(typeText(text))
  assert.deepEqual(f.gate.action(typeText('b')), denied)
})

const window = { appPid: intent.target.appPid, windowId: intent.target.windowId }

/** Sends keys one by one, as Live does, and stops at the first one refused. */
function press(f: ReturnType<typeof fixture>, keys: readonly string[]) {
  for (const key of keys) {
    if (f.gate.key(grant, key, window).kind !== 'allowed') return key
    f.gate.recordKey(key, window, true)
  }

  return null
}
const typeText = (text: string): ActionIntent => ({
  ...intent,
  action: 'type_text',
  args: { text },
})
const vscode = { bundleId: 'com.microsoft.VSCode', appName: 'Code', windowTitle: 'app.ts' }

test('recording Save never blocks the armed executor on another window read', () => {
  const f = fixture()

  f.setSurface(vscode)
  assert.equal(f.gate.key(grant, 'cmd+s', window).kind, 'allowed')
  const checked = f.reads()

  assert.ok(checked > 0)
  f.gate.recordKey('cmd+s', window, true)
  f.gate.recordKey('cmd+s', window, false)
  assert.equal(f.reads(), checked)
  f.gate.recordKey('cmd+v', window, true)
  assert.equal(f.reads(), checked + 1)
  assert.deepEqual(f.gate.key(grant, 'return', window), denied)
})

test('Live keys never write in a terminal; the closed navigation shortcuts still pass', () => {
  const f = fixture()

  f.setSurface({ bundleId: 'com.apple.Terminal', appName: 'Terminal', windowTitle: 'zsh' })
  for (const key of ['a', '1', '-', '/', 'space', 'return', 'enter', 'cmd+v', 'ctrl+r', 'tab'])
    assert.deepEqual(f.gate.key(grant, key, window), denied, key)
  for (const key of ['cmd+t', 'cmd+f', 'pageup', 'escape'])
    assert.deepEqual(f.gate.key(grant, key, window), { kind: 'allowed' }, key)
})

test('Live keys and typed text share one line', () => {
  const f = fixture()

  assert.equal(press(f, ['s', 'u', 'd', 'o']), 'o')
  f.gate.typedLine.clear()
  assert.equal(press(f, ['g', 'i', 't', 'space']), null)
  assert.deepEqual(f.gate.action(typeText('reset --hard')), denied)
  f.gate.typedLine.clear()
  f.gate.typedLine.recordDispatched(typeText('git rese'))
  assert.equal(press(f, ['t']), 't')
  f.gate.typedLine.clear()
  assert.equal(press(f, ['s', 'u', 'd', 'x', 'delete', 'o']), 'o')
})

test('ordinary Live keys pass, and Return starts a new line', () => {
  const f = fixture()

  assert.equal(
    press(f, ['shift+h', 'i', 'space', '2', 'return', 'down', 'tab', 'cmd+v', 'return', 'cmd+s']),
    null,
  )
  f.setSurface(vscode)
  assert.equal(press(f, ['l', 's', 'return', 'cmd+s', 'cmd+p', 'a', 'enter']), null)
  assert.equal(press(f, ['cmd+p', 'a', 'down', 'down', 'return']), null)
  assert.equal(press(f, ['up', 'down', 'return']), 'return')
})

test('where a shell may be listening, Return waits for the person after text nobody read', () => {
  for (const key of ['cmd+v', 'up', 'ctrl+r', 'tab', 'ctrl+y', 'opt+e', 'shift+4']) {
    const f = fixture()

    f.setSurface(vscode)
    assert.equal(press(f, [key]), null, key)
    for (const enter of ['return', 'enter', 'shift+return', 'ctrl+j', 'ctrl+m', 'ctrl+o'])
      assert.deepEqual(f.gate.key(grant, enter, window), denied, `${key} ${enter}`)
    assert.deepEqual(f.gate.action(typeText('\n')), denied, key)
    assert.equal(press(f, ['ctrl+c', 'l', 's', 'return']), null, key)
  }
})

test('a key with an unknown outcome never clears the line it was typed on', () => {
  const f = fixture()

  f.setSurface(vscode)
  f.gate.typedLine.recordDispatched(typeText('git '))
  for (const key of ['return', 'delete', 'ctrl+c']) f.gate.recordKey(key, window, false)
  assert.deepEqual(f.gate.action(typeText('reset --hard')), denied)
  assert.deepEqual(f.gate.key(grant, 'return', window), denied)
})

test('a Live key is refused for another window, another grant or without the watchdog', () => {
  const f = fixture()

  assert.deepEqual(f.gate.key(grant, 'a', { ...window, windowId: 9 }), denied)
  assert.deepEqual(f.gate.key({ ...grant, generation: 2 }, 'a', window), denied)
  f.setHealth({ tapActive: false })
  assert.deepEqual(f.gate.key(grant, 'a', window), { kind: 'comm_error' })
})

test('what macOS itself asks is never read nor pressed', () => {
  const f = fixture()

  for (const bundleId of [
    'com.apple.SecurityAgent',
    'com.apple.UserNotificationCenter',
    'com.apple.coreservices.uiagent',
    'com.apple.LocalAuthentication.UIAgent',
    'com.apple.LocalAuthenticationUIService',
    'com.apple.accessibility.universalAccessAuthWarn',
  ]) {
    f.setSurface({ ...ordinary, bundleId, appName: 'System' })
    assert.deepEqual(f.gate.capture(grant), denied, bundleId)
    assert.deepEqual(f.gate.action(intent), denied, bundleId)
  }
  f.setSurface({ ...ordinary, bundleId: 'com.apple.finder', appName: 'Finder' })
  assert.equal(f.gate.capture(grant).kind, 'allowed')
})

test('a covered window passes only in the background, by every rule of the one in front', () => {
  const own: SkybergaGrant = { ...grant, mode: 'background' }
  const covered = { ...ordinary, focused: false }
  const check = (given: Partial<Surface>, health: Partial<GuardHealth> = {}, asked = own) => {
    const f = fixture()

    f.setGrant(asked)
    f.setHealth({ tapActive: true, secureInput: false, human: false, ...health })
    const seen = { ...covered, ...given }
    const kinds = [
      f.gate.capture(asked, seen, true).kind,
      f.gate.key(asked, 'cmd+v', window, seen, true).kind,
    ]

    return [...new Set(kinds)].join()
  }

  assert.equal(check({}), 'allowed')
  assert.equal(check({}, {}, grant), 'policy_denied')
  assert.equal(check({ bundleId: 'com.apple.Passwords', appName: 'Passwords' }), 'policy_denied')
  assert.equal(check({ category: 'credentials' }), 'policy_denied')
  assert.equal(check({}, { secureInput: true }), 'comm_error')
  assert.equal(check({}, { human: true }), 'busy_human')
  const f = fixture()

  f.setGrant(own)
  assert.equal(f.gate.capture(own, covered).kind, 'policy_denied')
  assert.equal(f.gate.key(own, 'cmd+v', window, covered).kind, 'policy_denied')
  assert.equal(f.gate.capture(own, null, true).kind, 'comm_error')
})

test('what Safari asks over a page follows the same protections, by the site it names', () => {
  const safari = { bundleId: 'com.apple.Safari', appName: 'Safari', windowTitle: 'Bill' }
  const asked = (change?: (f: ReturnType<typeof fixture>) => void, site = 'lab.test') => {
    const f = fixture()

    f.setSurface({ ...safari, pages: null, pageTimedOut: true })
    change?.(f)

    return f.gate.prompt(grant, site).kind
  }

  assert.equal(asked(), 'allowed')
  assert.equal(asked(undefined, 'nubank.com.br'), 'policy_denied')
  assert.equal(
    asked((f) => f.setSurface({ windowTitle: 'Nubank' })),
    'policy_denied',
  )
  assert.equal(
    asked((f) => f.denyApp('com.apple.Safari')),
    'policy_denied',
  )
  assert.equal(
    asked((f) => f.setGrant({ ...grant, generation: 2 })),
    'policy_denied',
  )
  assert.equal(
    asked((f) => f.setHealth({ secureInput: true })),
    'comm_error',
  )
  registerOwnOrigins(() => ['https://app.mexerica.test'])
  try {
    assert.equal(asked(undefined, 'app.mexerica.test'), 'policy_denied')
  } finally {
    registerOwnOrigins(() => [])
  }
})
