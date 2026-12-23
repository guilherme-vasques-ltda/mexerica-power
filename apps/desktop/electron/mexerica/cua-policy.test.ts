import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LocalCuaStream } from '../main/local-runtime/cua-stream.ts'

import {
  browsersAllowedHere,
  cuaCallPolicy,
  cuaModeOf,
  evaluateCuaCall,
  registerBrowserAccess,
} from './cua-policy.ts'
import { isSensitiveApp } from './cua-sensitive-apps.ts'

const call = (tool: string, args: Record<string, unknown> = {}) => ({ tool, arguments: args })

test('a call the server did not classify as app control runs in observe mode', () => {
  assert.equal(cuaModeOf({ tool: 'click' }), 'observe')
  assert.equal(cuaModeOf({ tool: 'click', computerAccess: 'screen' }), 'observe')
  assert.equal(cuaModeOf({ tool: 'click', computerAccess: 'apps' }), 'control')
  assert.equal(cuaModeOf({ tool: 'click', computerAccess: 'APPS' }), 'observe')
})

test('observe refuses clicks, typing, keys, drags and batched steps', () => {
  for (const tool of [
    'click',
    'type_text',
    'press_key',
    'drag',
    'scroll',
    'run_steps',
    'launch_app',
  ]) {
    const verdict = evaluateCuaCall(call(tool, { pid: 7 }), { mode: 'observe' })

    assert.equal(verdict.allow, false, tool)
  }
})

test('observe refuses JavaScript for the Codex App, which can act on the screen', () => {
  assert.equal(evaluateCuaCall({ code: 'await cua.click()' }, { mode: 'observe' }).allow, false)
})

test('observe still reads the screen of an ordinary app', () => {
  const target = { name: 'Finder', bundleId: 'com.apple.finder' }

  assert.deepEqual(evaluateCuaCall(call('get_guide'), { mode: 'observe' }), { allow: true })
  assert.deepEqual(
    evaluateCuaCall(call('get_window_state', { pid: 7, window_id: 1 }), {
      mode: 'observe',
      target,
    }),
    { allow: true },
  )
})

test('control lets input reach an ordinary app', () => {
  const verdict = evaluateCuaCall(call('click', { pid: 7, x: 1, y: 2 }), {
    mode: 'control',
    target: { name: 'TextEdit', bundleId: 'com.apple.TextEdit' },
  })

  assert.deepEqual(verdict, { allow: true })
})

test('password, keychain and system authentication apps are recognised by id and by localised name', () => {
  for (const app of [
    { bundleId: 'com.apple.Passwords' },
    { bundleId: 'com.apple.keychainaccess' },
    { bundleId: 'com.apple.SecurityAgent' },
    { bundleId: 'com.1password.1password' },
    { bundleId: 'com.bitwarden.desktop' },
    { name: 'Senhas' },
    { name: 'Contraseñas' },
    { name: 'Passwords' },
    { name: 'Acesso às Chaves' },
    { name: 'acesso as chaves' },
    { name: 'Acceso a Llaveros' },
    { name: 'Keychain Access' },
    { name: 'KeePassXC' },
    { path: '/Applications/1Password.app/Contents/MacOS/1Password' },
    { path: 'C:\\Program Files\\Bitwarden\\Bitwarden.exe' },
    { path: 'C:\\Windows\\System32\\CredentialUIBroker.exe' },
  ])
    assert.equal(isSensitiveApp(app), true, JSON.stringify(app))
  for (const app of [
    { name: 'Finder' },
    { bundleId: 'com.apple.TextEdit' },
    { path: '/Applications/Notes.app/Contents/MacOS/Notes' },
    {},
  ])
    assert.equal(isSensitiveApp(app), false, JSON.stringify(app))
})

test('a sensitive target is refused for reading and for input, even in control mode', () => {
  const target = { name: 'Acesso às Chaves' }

  for (const mode of ['observe', 'control'] as const) {
    assert.equal(evaluateCuaCall(call('screenshot', { pid: 9 }), { mode, target }).allow, false)
    assert.equal(
      evaluateCuaCall(call('get_window_state', { pid: 9 }), { mode, target }).allow,
      false,
    )
  }
  assert.equal(
    evaluateCuaCall(call('type_text', { pid: 9, text: 'x' }), { mode: 'control', target }).allow,
    false,
  )
})

test('a sensitive app named in the arguments is refused without any lookup', () => {
  const verdict = evaluateCuaCall(call('launch_app', { bundle_id: 'com.apple.Passwords' }), {
    mode: 'control',
  })

  assert.equal(verdict.allow, false)
})

test('a whole-screen capture is refused while a sensitive app is in front', () => {
  const verdict = evaluateCuaCall(call('screenshot'), {
    mode: 'observe',
    frontmost: { bundleId: 'com.apple.SecurityAgent' },
  })

  assert.equal(verdict.allow, false)
})

test('with allowedApps on, a whole-screen capture is refused and only listed apps are reachable', () => {
  const allowedApps = ['com.apple.TextEdit', 'Notas']

  assert.equal(evaluateCuaCall(call('screenshot'), { mode: 'observe', allowedApps }).allow, false)
  assert.equal(evaluateCuaCall(call('capture'), { mode: 'observe', allowedApps }).allow, false)
  assert.equal(
    evaluateCuaCall(call('screenshot', { pid: 3, window_id: 4 }), {
      mode: 'observe',
      allowedApps,
      target: { bundleId: 'com.apple.TextEdit' },
    }).allow,
    true,
  )
  assert.equal(
    evaluateCuaCall(call('click', { pid: 3 }), {
      mode: 'control',
      allowedApps,
      target: { name: 'Notas' },
    }).allow,
    true,
  )
  assert.equal(
    evaluateCuaCall(call('click', { pid: 5 }), {
      mode: 'control',
      allowedApps,
      target: { name: 'Safari' },
    }).allow,
    false,
  )
  assert.equal(
    evaluateCuaCall(call('click', { pid: 5 }), { mode: 'control', allowedApps }).allow,
    false,
  )
  assert.equal(evaluateCuaCall({ code: 'x' }, { mode: 'control', allowedApps }).allow, false)
})

test('an empty allowedApps list is treated as switched off, not as allow-nothing silently', () => {
  assert.equal(
    evaluateCuaCall(call('screenshot'), {
      mode: 'observe',
      allowedApps: [],
      frontmost: { name: 'Finder' },
    }).allow,
    true,
  )
})

test('allowedApps never lets a sensitive app through', () => {
  const verdict = evaluateCuaCall(call('screenshot', { pid: 3 }), {
    mode: 'control',
    allowedApps: ['com.apple.Passwords'],
    target: { bundleId: 'com.apple.Passwords' },
  })

  assert.equal(verdict.allow, false)
})

test('the gate resolves the target process and the app in front before deciding', async () => {
  const looked: number[] = []
  const policy = cuaCallPolicy({
    resolvePid: async (pid) => {
      looked.push(pid)

      return pid === 9 ? { name: 'Senhas' } : { name: 'TextEdit' }
    },
    frontmost: async () => ({ name: 'Finder' }),
  })

  assert.equal(
    (await policy({ ...call('get_window_state', { pid: 9 }), computerAccess: 'screen' })).allow,
    false,
  )
  assert.equal(
    (await policy({ ...call('click', { pid: 1 }), computerAccess: 'screen' })).allow,
    false,
  )
  assert.equal((await policy({ ...call('click', { pid: 1 }), computerAccess: 'apps' })).allow, true)
  assert.equal((await policy({ ...call('screenshot'), computerAccess: 'screen' })).allow, true)
  assert.deepEqual(looked, [9, 1, 1])
})

test('a lookup that fails is unknown, never sensitive-free under allowedApps', async () => {
  const policy = cuaCallPolicy({
    allowedApps: () => ['com.apple.TextEdit'],
    resolvePid: async () => {
      throw new Error('ps failed')
    },
    frontmost: async () => null,
  })

  assert.equal(
    (await policy({ ...call('click', { pid: 1 }), computerAccess: 'apps' })).allow,
    false,
  )
})

test('every refusal says why in plain words', () => {
  const verdict = evaluateCuaCall(call('click', { pid: 1 }), { mode: 'observe' })

  assert.equal(verdict.allow, false)
  if (!verdict.allow) assert.match(verdict.reason, /observe/i)
})

test('an agent stream applies the guard by default', async () => {
  // A driver that exits at once: a refused call must not need it, and nothing is left running.
  const stream = new LocalCuaStream({
    gate: () => true,
    driver: () => ({ command: process.execPath, args: ['-e', ''], env: {} }),
  })
  const result = await new Promise<{ isError?: boolean; content: unknown[] }>((resolve) => {
    stream.addEventListener('message', (event) => {
      const data = JSON.parse(String((event as { data?: string }).data)) as {
        t: string
        result: never
      }

      if (data.t === 'result') resolve(data.result)
    })
    stream.addEventListener('open', () =>
      stream.send(
        JSON.stringify({
          t: 'call',
          session: 's-default',
          turn: 't',
          tool: 'type_text',
          arguments: { text: 'hello' },
          computerAccess: 'screen',
        }),
      ),
    )
  })

  assert.equal(result.isError, true)
  assert.match(JSON.stringify(result.content), /observe/)
})

test('every app a batch of steps names is checked before the batch runs', () => {
  const steps = {
    steps: [
      { tool: 'click', arguments: { pid: 3, x: 1, y: 1 } },
      { tool: 'type_text', arguments: { bundle_id: 'com.apple.keychainaccess', text: 'x' } },
    ],
  }

  assert.equal(evaluateCuaCall(call('run_steps', steps), { mode: 'control' }).allow, false)
})

test('a batch that switches to an app outside allowedApps is refused before the first step', async () => {
  const policy = cuaCallPolicy({
    allowedApps: () => ['TextEdit'],
    resolvePid: async (pid) => (pid === 3 ? { name: 'TextEdit' } : { name: 'Safari' }),
    frontmost: async () => null,
  })
  const steps = {
    steps: [
      { tool: 'click', arguments: { pid: 3, x: 1, y: 1 } },
      { tool: 'click', arguments: { pid: 4, x: 1, y: 1 } },
    ],
  }

  assert.equal((await policy({ ...call('run_steps', steps), computerAccess: 'apps' })).allow, false)
})

test('a sensitive process hidden in a batch is found by its pid', async () => {
  const policy = cuaCallPolicy({
    resolvePid: async (pid) =>
      pid === 9 ? { bundleId: 'com.bitwarden.desktop' } : { name: 'TextEdit' },
    frontmost: async () => null,
  })
  const steps = {
    steps: [
      { tool: 'click', arguments: { pid: 3 } },
      { tool: 'click', arguments: { pid: 9 } },
    ],
  }

  assert.equal((await policy({ ...call('run_steps', steps), computerAccess: 'apps' })).allow, false)
})

test('input with no target is refused while a sensitive app is in front, since it would land there', async () => {
  const policy = cuaCallPolicy({ frontmost: async () => ({ name: 'Senhas' }) })

  assert.equal(
    (await policy({ ...call('press_key', { key: 'return' }), computerAccess: 'apps' })).allow,
    false,
  )
})

test('the allowed apps the server sends with a call are enforced here', async () => {
  const policy = cuaCallPolicy({
    resolvePid: async (pid) => (pid === 3 ? { name: 'TextEdit' } : { name: 'Safari' }),
    frontmost: async () => ({ name: 'Finder' }),
  })
  const scoped = { computerAccess: 'apps', allowedApps: ['TextEdit'] }

  assert.equal((await policy({ ...call('click', { pid: 3 }), ...scoped })).allow, true)
  assert.equal((await policy({ ...call('click', { pid: 4 }), ...scoped })).allow, false)
  assert.equal((await policy({ ...call('screenshot'), ...scoped })).allow, false)
  assert.equal((await policy({ ...call('screenshot'), computerAccess: 'screen' })).allow, true)
})

test('allowed apps that are not a list of names are ignored, never widened', async () => {
  const policy = cuaCallPolicy({
    resolvePid: async () => ({ name: 'Safari' }),
    frontmost: async () => null,
  })

  assert.equal(
    (
      await policy({
        ...call('click', { pid: 4 }),
        computerAccess: 'apps',
        allowedApps: ['TextEdit', 7] as never,
      })
    ).allow,
    false,
  )
})

test('a process whose app cannot be named is refused, for input and for reading', async () => {
  const policy = cuaCallPolicy({
    resolvePid: async () => {
      throw new Error('ps failed')
    },
    frontmost: async () => ({ name: 'Finder' }),
  })

  assert.equal(
    (await policy({ ...call('click', { pid: 1 }), computerAccess: 'apps' })).allow,
    false,
  )
  assert.equal(
    (await policy({ ...call('screenshot', { pid: 1 }), computerAccess: 'screen' })).allow,
    false,
  )
})

test('a window named without its process is refused, since its app is not proven', async () => {
  const policy = cuaCallPolicy({ frontmost: async () => ({ name: 'Finder' }) })

  assert.equal(
    (await policy({ ...call('type_text', { window_id: 9, text: 'x' }), computerAccess: 'apps' }))
      .allow,
    false,
  )
  assert.equal(
    (await policy({ ...call('screenshot', { window_id: 9 }), computerAccess: 'screen' })).allow,
    false,
  )
})

test('JavaScript runs only with a known, ordinary app in front', async () => {
  const front = (app: { name: string } | null) => cuaCallPolicy({ frontmost: async () => app })
  const js = { code: 'await cua.getState()', computerAccess: 'apps' }

  assert.equal((await front({ name: 'TextEdit' })(js)).allow, true)
  assert.equal((await front({ name: '1Password' })(js)).allow, false)
  assert.equal((await front(null)(js)).allow, false)
})

test('a call with no target is refused while the app in front cannot be read', async () => {
  const unknown = cuaCallPolicy({ frontmost: async () => null })
  const known = cuaCallPolicy({ frontmost: async () => ({ name: 'Finder' }) })

  assert.equal((await unknown({ ...call('screenshot'), computerAccess: 'screen' })).allow, false)
  assert.equal(
    (await unknown({ ...call('press_key', { key: 'a' }), computerAccess: 'apps' })).allow,
    false,
  )
  assert.equal((await known({ ...call('screenshot'), computerAccess: 'screen' })).allow, true)
  assert.equal((await unknown({ ...call('list_apps'), computerAccess: 'screen' })).allow, true)
})

test('an agent stream checks its calls itself, whatever host it is given', async () => {
  const ran: unknown[] = []
  const stream = new LocalCuaStream({
    gate: () => true,
    driver: () => ({ command: process.execPath, args: ['-e', ''], env: {} }),
    host: () =>
      ({
        run: async (c: unknown) => {
          ran.push(c)

          return { content: [{ type: 'text', text: 'ran' }] }
        },
      }) as never,
  })
  const result = await new Promise<{ isError?: boolean; content: unknown[] }>((resolve) => {
    stream.addEventListener('message', (event) => {
      const data = JSON.parse(String((event as { data?: string }).data)) as {
        t: string
        result: never
      }

      if (data.t === 'result') resolve(data.result)
    })
    stream.addEventListener('open', () =>
      stream.send(
        JSON.stringify({
          t: 'call',
          session: 's-own-host',
          turn: 't',
          tool: 'click',
          arguments: { pid: 1 },
          computerAccess: 'screen',
        }),
      ),
    )
  })

  assert.equal(result.isError, true)
  assert.deepEqual(ran, [])
})

test('Mexerica itself is refused for reading, capture, input and launch, in every mode', () => {
  const own = [
    { pid: process.pid },
    { bundleId: 'computer.mexerica.desktop' },
    { path: '/Applications/Mexerica.app/Contents/MacOS/Mexerica' },
    { path: 'C:\\Program Files\\Mexerica\\Mexerica.exe' },
  ]

  for (const target of own)
    for (const mode of ['observe', 'control'] as const)
      for (const tool of [
        'screenshot',
        'get_window_state',
        'list_windows',
        'click',
        'double_click',
        'type_text',
        'press_key',
        'drag',
        'scroll',
        'move_cursor',
        'perform_action',
      ]) {
        const verdict = evaluateCuaCall(call(tool, { pid: 9, window_id: 1 }), {
          mode,
          target,
          allowedApps: ['Mexerica', 'computer.mexerica.desktop'],
        })

        assert.equal(verdict.allow, false, `${tool} ${mode} ${JSON.stringify(target)}`)
        assert.match(verdict.allow ? '' : verdict.reason, /Mexerica itself/)
      }
  for (const args of [{ bundle_id: 'computer.mexerica.desktop' }, { app: 'Mexerica' }])
    assert.equal(evaluateCuaCall(call('launch_app', args), { mode: 'control' }).allow, false)
})

test('windows are listed whatever is in front, and the screen is still not captured', () => {
  for (const frontmost of [
    { bundleId: 'computer.mexerica.desktop', name: 'Mexerica' },
    { bundleId: 'com.apple.keychainaccess', name: 'Keychain Access' },
    { bundleId: 'com.google.Chrome', name: 'Google Chrome' },
  ]) {
    const front = { mode: 'observe', frontmost, allowBrowsers: false } as const

    assert.equal(evaluateCuaCall(call('list_windows', {}), front).allow, true, frontmost.name)
    assert.equal(evaluateCuaCall(call('screenshot', {}), front).allow, false, frontmost.name)
    assert.equal(
      evaluateCuaCall(call('list_windows', {}), { ...front, allowedApps: ['Notes'] }).allow,
      false,
    )
  }
})

test('windows are listed where the app in front is unknown, and nothing else goes untargeted', () => {
  const unknown = { mode: 'observe', frontmost: null } as const

  assert.equal(evaluateCuaCall(call('list_windows', {}), unknown).allow, true)
  assert.equal(evaluateCuaCall(call('screenshot', {}), unknown).allow, false)
  assert.equal(
    evaluateCuaCall(call('list_windows', {}), { ...unknown, allowedApps: ['Notes'] }).allow,
    false,
  )
})

test('a batch with one step on Mexerica is refused as a whole', () => {
  const verdict = evaluateCuaCall(
    call('run_steps', {
      steps: [
        { tool: 'click', pid: 3 },
        { tool: 'click', pid: 9 },
      ],
    }),
    { mode: 'control', targets: [{ name: 'Notes' }, { pid: process.pid }] },
  )

  assert.equal(verdict.allow, false)
})

test('a whole-screen capture or untargeted input is refused while Mexerica is in front', () => {
  const frontmost = { bundleId: 'computer.mexerica.desktop' }

  assert.equal(evaluateCuaCall(call('screenshot'), { mode: 'observe', frontmost }).allow, false)
  assert.equal(evaluateCuaCall(call('press_key'), { mode: 'control', frontmost }).allow, false)
  assert.equal(
    evaluateCuaCall(call('screenshot'), { mode: 'observe', frontmost: { name: 'Notes' } }).allow,
    true,
  )
})

test('the live guard refuses a pid that belongs to Mexerica, whatever its name', async () => {
  const policy = cuaCallPolicy({ resolvePid: async () => ({ name: 'Harmless' }) })
  const own = await policy({
    tool: 'get_window_state',
    arguments: { pid: process.pid, window_id: 1 },
  })
  const other = await policy({ tool: 'get_window_state', arguments: { pid: 1234, window_id: 1 } })

  assert.equal(own.allow, false)
  assert.equal(other.allow, true)
})

test('a browser window is refused for the driver, since its page cannot be proven not the app', () => {
  for (const target of [
    { bundleId: 'com.google.Chrome' },
    { name: 'Safari' },
    { path: '/Applications/Firefox.app/Contents/MacOS/firefox' },
  ]) {
    const verdict = evaluateCuaCall(call('get_window_state', { pid: 4, window_id: 1 }), {
      mode: 'observe',
      target,
    })

    assert.equal(verdict.allow, false, JSON.stringify(target))
    assert.match(verdict.allow ? '' : verdict.reason, /browser windows.*Chrome extension/s)
  }
  assert.equal(
    evaluateCuaCall(call('screenshot'), { mode: 'observe', frontmost: { name: 'Google Chrome' } })
      .allow,
    false,
  )
})

test('the live guard refuses a browser pid with a neutral name and a pid it cannot name', async () => {
  const browser = cuaCallPolicy({
    resolvePid: async () => ({
      path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    }),
  })
  const unknown = cuaCallPolicy({ resolvePid: async () => null })
  const read = { tool: 'screenshot', arguments: { pid: 4321, window_id: 1 } }

  assert.equal((await browser(read)).allow, false)
  assert.equal((await unknown(read)).allow, false)
})

test("with the owner's browser switch on, a browser is reachable but Mexerica and secrets stay out (MEP-1241)", () => {
  const chrome = { bundleId: 'com.google.Chrome' }

  for (const mode of ['observe', 'control'] as const) {
    assert.equal(
      evaluateCuaCall(call('get_window_state', { pid: 4, window_id: 1 }), {
        mode,
        target: chrome,
        allowBrowsers: true,
      }).allow,
      true,
    )
  }
  assert.equal(
    evaluateCuaCall(call('screenshot'), {
      mode: 'observe',
      frontmost: { name: 'Google Chrome' },
      allowBrowsers: true,
    }).allow,
    true,
  )
  for (const target of [
    { name: 'Mexerica' },
    { bundleId: 'com.apple.Passwords' },
    { name: 'Nuphos Browser' },
  ]) {
    assert.equal(
      evaluateCuaCall(call('click', { pid: 4, window_id: 1 }), {
        mode: 'control',
        target,
        allowBrowsers: true,
      }).allow,
      false,
      JSON.stringify(target),
    )
  }
  assert.equal(
    evaluateCuaCall(call('get_window_state', { pid: 4, window_id: 1 }), {
      mode: 'observe',
      target: chrome,
      allowBrowsers: false,
    }).allow,
    false,
  )
})

test('browsers follow the switch the host registered, and stay out when none or when it fails', () => {
  const read = call('get_window_state', { pid: 4, window_id: 1 })
  const target = { name: 'Safari' }

  assert.equal(browsersAllowedHere(), false)
  try {
    registerBrowserAccess(() => true)
    assert.equal(browsersAllowedHere(), true)
    assert.equal(evaluateCuaCall(read, { mode: 'observe', target }).allow, true)
    registerBrowserAccess(() => {
      throw new Error('unreadable')
    })
    assert.equal(browsersAllowedHere(), false)
    assert.equal(evaluateCuaCall(read, { mode: 'observe', target }).allow, false)
  } finally {
    registerBrowserAccess(() => false)
  }
})
