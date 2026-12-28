import assert from 'node:assert/strict'
import { test } from 'node:test'

import { grantedAppOfPid, listedApp } from './cua-app-identity.ts'
import { actionRefusal, appRefusal } from './cua-destination.ts'
import { currentCall, localFile, lockManifest, lockPolicy, planInput } from './cua-lock.ts'
import { seenWindow } from './cua-seen.ts'

import type { Action } from './cua-lock.ts'
import type { SeenWindow } from './cua-seen.ts'

const at = { pid: 7, window_id: 9 }
const refused = (tool: string | undefined, args?: Record<string, unknown>) => {
  const result = planInput({ tool, arguments: args })

  return 'refusal' in result ? result.refusal : undefined
}

test('an action names its process, its window and what in it', () => {
  assert.equal(refused('click', { ...at, element_token: 's0a:1' }), undefined)
  assert.equal(refused('click', { ...at, x: 1, y: 2 }), undefined)
  assert.equal(refused('drag', { ...at, from_x: 1, from_y: 2, to_x: 3, to_y: 4 }), undefined)
  for (const [tool, args] of [
    ['click', { pid: 7, element_token: 's0a:1' }],
    ['click', { window_id: 9, x: 1, y: 2 }],
    ['click', at],
    ['click', { ...at, x: 1 }],
    ['click', { ...at, element_token: 'made up' }],
    ['click', { ...at, x: 1, y: 2, target: { kind: 'desktop' } }],
    ['set_value', { ...at, value: 'x' }],
    ['run_script', { script: 'return 1' }],
    ['clipboard_read', {}],
    ['kill_app', { pid: 7 }],
  ] as const)
    assert.match(refused(tool, args) ?? '', /destination cannot be verified/, tool)
  assert.match(refused(undefined) ?? '', /destination cannot be verified/)
})

test('the names the driver dropped are run as what they do, alone and in a batch', () => {
  const target = { ...at, element_token: 's0a:1' }
  const steps = [
    { tool: 'double_click', args: target },
    { tool: 'right_click', args: target },
    { tool: 'hotkey', args: { ...target, keys: ['ctrl', 'shift', 's'] } },
    { tool: 'hotkey', args: { ...target, keys: 'cmd+s' } },
  ]
  const now = [
    { tool: 'click', args: { ...target, count: 2 } },
    { tool: 'click', args: { ...target, button: 'right' } },
    { tool: 'press_key', args: { ...target, key: 's', modifiers: ['ctrl', 'shift'] } },
    { tool: 'press_key', args: { ...target, key: 's', modifiers: ['cmd'] } },
  ]
  const batch = planInput({ tool: 'run_steps', arguments: { steps } })

  assert.ok('plan' in batch)
  assert.deepEqual(batch.plan.args.steps, now)
  for (const [index, step] of steps.entries()) {
    const one = planInput({ tool: step.tool, arguments: step.args })

    assert.ok('plan' in one && one.plan.kind === 'act')
    assert.deepEqual({ tool: one.plan.tool, args: one.plan.args }, now[index])
  }
  assert.match(refused('hotkey', { ...target, keys: ['a', 'b'] }) ?? '', /cannot be verified/)
  assert.doesNotMatch(
    lockManifest([{ bundle_id: 'a' }]) + lockPolicy(true),
    /hotkey|double_click|right_click/,
  )
})

test('a batch is held to the same rule in every step, with nothing left to guess', () => {
  const step = { tool: 'click', args: { element_token: 's0a:1' } }
  const planned = planInput({ tool: 'run_steps', arguments: { ...at, steps: [step], observe: {} } })

  assert.ok('plan' in planned && planned.plan.kind === 'act')
  assert.deepEqual(planned.plan.args, {
    observe: {},
    steps: [{ tool: 'click', args: { ...at, element_token: 's0a:1' } }],
  })
  for (const steps of [
    [],
    [step, { type_text: { window: 'Other', text: 'x' } }],
    [{ tool: 'type_text', args: { text: 'x', window: 'Other' }, expect: [] }],
    [{ tool: 'run_steps', args: { steps: [step] } }],
    Array.from({ length: 51 }, () => step),
  ])
    assert.match(refused('run_steps', { ...at, steps }) ?? '', /cannot be verified/)
  assert.match(refused('run_steps', { steps: [step] }) ?? '', /cannot be verified/)
  assert.match(refused('run_steps', { ...at, app: 'Other', steps: [step] }) ?? '', /cannot be/)
})

test('a launch opens one app and only documents', () => {
  assert.equal(refused('launch_app', { name: 'TextEdit', urls: ['/Users/a/nota.txt'] }), undefined)
  for (const args of [
    {},
    { name: 'A', bundle_id: 'b' },
    { name: 'A', additional_arguments: ['-c', 'x'] },
    { name: 'A', urls: ['https://example.com'] },
    { name: 'A', urls: ['/Users/a/x.command'] },
  ])
    assert.match(refused('launch_app', args) ?? '', /cannot be verified/)
  assert.equal(localFile('file:///Users/a/caf%C3%A9.txt'), '/Users/a/café.txt')
  assert.equal(localFile('file:///C:/a/b.txt'), 'C:/a/b.txt')
  for (const url of [
    'file://host/a.txt',
    '//host/a.txt',
    '\\\\host\\a.txt',
    'a.txt',
    '/a/b.app/',
    '/a/b.EXE',
  ])
    assert.equal(localFile(url), null, url)
})

test('the two files of the lock hold what was proven together', () => {
  const manifest = lockManifest([{ bundle_id: 'com.apple.TextEdit' }], ['/Users/a/n.txt'])

  assert.match(manifest, /bundle_id: "com.apple.TextEdit"/)
  assert.match(manifest, /files:\n {4}read:\n {6}- "\/Users\/a\/n.txt"/)
  assert.match(manifest, /display: false/)
  assert.doesNotMatch(manifest, /clipboard|run_script/)
  assert.match(lockManifest([{ executable: 'C:\\a "b".exe' }]), /"C:\\\\a \\"b\\".exe"/)
  assert.doesNotMatch(lockPolicy(false), /window_id/)
  assert.match(lockPolicy(true), /window_id/)
  assert.match(lockPolicy(false), /tool: type_text[\s\S]*element_token/)
})

const seen = (
  elements: Record<string, object> = {},
  facts: Partial<SeenWindow> = {},
): SeenWindow => ({
  elements: new Map(Object.entries(elements)),
  complete: true,
  noFocus: false,
  uncut: false,
  ...facts,
})
const editor = { pid: 7, bundleId: 'com.apple.TextEdit', name: 'TextEdit', title: 'nota.txt' }
const judge = (
  tool: string,
  args: Record<string, unknown>,
  window?: SeenWindow,
  place = editor,
  front = false,
  platform: NodeJS.Platform = 'darwin',
) =>
  actionRefusal(
    {
      ...currentCall(tool, { ...at, ...args }),
      ...at,
      ...(args.element_token ? { token: args.element_token as string } : {}),
    } as Action,
    place,
    window,
    { front, platform },
  )

test('password, vault and payment places are left to the person', () => {
  const field = { element_token: 's1:1', text: 'x' }

  assert.equal(judge('type_text', field, seen({ 's1:1': { role: 'AXTextArea' } })), undefined)
  for (const element of [
    { role: 'AXTextField', subrole: 'AXSecureTextField' },
    { role: 'Edit', is_password: true },
    { role: 'AXTextField', label: 'Senha' },
    { role: 'AXTextField', placeholder: 'Card number' },
  ])
    assert.match(judge('type_text', field, seen({ 's1:1': element })) ?? '', /only the person/)
  assert.match(
    judge('click', { x: 1, y: 1 }, seen(), { ...editor, title: 'PayPal' }) ?? '',
    /only the/,
  )
})

test('a button that finishes a purchase is left to the person, on every system', () => {
  for (const element of [
    { role: 'AXButton', label: 'Comprar agora' },
    { role: 'Button', label: 'Place your order' },
  ])
    assert.match(
      judge('click', { element_token: 's1:1' }, seen({ 's1:1': element })) ?? '',
      /only the person/,
    )
  assert.equal(
    judge(
      'click',
      { element_token: 's1:1' },
      seen({ 's1:1': { role: 'AXButton', label: 'Send' } }),
    ),
    undefined,
  )
})

test('a click that lands on a purchase button is left to the person, whatever it names', () => {
  const box = (x: number, y: number, w: number, h: number) => ({ frame: { x, y, w, h } })
  const page = (label: string) =>
    seen({
      's1:1': { element_index: 1, role: 'AXGroup', label: 'Resumo', ...box(0, 0, 100, 60) },
      's1:2': {
        element_index: 2,
        parent_index: 1,
        role: 'AXButton',
        label,
        ...box(40, 25, 20, 10),
      },
      's1:3': { element_index: 3, parent_index: 2, role: 'AXStaticText', label: 'R$ 50' },
      's1:4': {
        element_index: 4,
        parent_index: 1,
        role: 'AXButton',
        label: 'Voltar',
        ...box(0, 0, 10, 9),
      },
    })

  for (const token of ['s1:1', 's1:3'])
    for (const tool of ['click', 'double_click']) {
      assert.match(
        judge(tool, { element_token: token }, page('Comprar agora')) ?? '',
        /only the person/,
      )
      assert.equal(judge(tool, { element_token: token }, page('Ver detalhes')), undefined)
    }
  assert.equal(judge('click', { element_token: 's1:4' }, page('Comprar agora')), undefined)
  assert.equal(judge('scroll', { element_token: 's1:1' }, page('Comprar agora')), undefined)
})

test('an element nobody read, or typing with none, does not run', () => {
  assert.match(judge('click', { element_token: 's9:1' }, seen()) ?? '', /get_window_state/)
  assert.match(judge('type_text', { text: 'x' }) ?? '', /get_window_state/)
  assert.match(judge('type_text', { text: 'x' }, seen({}, { complete: false })) ?? '', /get_window/)
  assert.match(judge('type_text', { text: 'x' }, seen(), editor, true) ?? '', /get_window_state/)
  assert.equal(judge('type_text', { text: 'x' }, seen()), undefined)
  assert.equal(
    judge('type_text', { text: 'x' }, seen({}, { complete: false, noFocus: true }), editor, true),
    undefined,
  )
})

test('a tab in the text cannot walk into a password field', () => {
  const args = { element_token: 's1:1', text: 'nome\tsegredo' }
  const open = { 's1:1': { role: 'AXTextField', label: 'Nome' } }

  assert.equal(judge('type_text', args, seen(open)), undefined)
  assert.match(
    judge('type_text', args, seen({ ...open, 's1:2': { role: 'Edit', is_password: true } })) ?? '',
    /only the person/,
  )
})

test('shells, settings and Mexerica itself take no input', () => {
  for (const app of [
    { bundleId: 'com.apple.Terminal', name: 'Terminal' },
    { bundleId: 'com.microsoft.VSCode', name: 'Visual Studio Code' },
    { name: 'powershell.exe', path: 'C:\\Windows\\System32\\powershell.exe' },
    { name: 'explorer.exe' },
  ])
    assert.match(appRefusal(app) ?? '', /local_exec/, app.name)
  for (const app of [
    { bundleId: 'com.apple.systempreferences', name: 'System Settings' },
    { name: 'SystemSettings.exe' },
    { bundleId: 'com.apple.Passwords' },
    { bundleId: 'computer.mexerica.desktop', name: 'Mexerica' },
  ])
    assert.match(appRefusal(app) ?? '', /never changes/, app.name ?? app.bundleId)
  assert.equal(appRefusal({ bundleId: 'com.apple.TextEdit', name: 'TextEdit' }), undefined)
  assert.equal(appRefusal({ name: 'notepad.exe' }, 'Untitled - Notepad'), undefined)
})

test('system shortcuts are refused and a browser window only changes tabs', () => {
  const chrome = { pid: 7, bundleId: 'com.google.Chrome', name: 'Google Chrome', title: 'Chat' }
  const window = seen({ 's1:1': { role: 'AXTextField', label: 'Address' } })
  const token = { element_token: 's1:1' }

  for (const args of [
    { keys: ['cmd', 'space'] },
    { keys: ['win', 'r'] },
    { keys: ['alt', 'tab'] },
    { keys: ['ctrl', 'super', 'x'] },
    {},
  ])
    assert.match(judge('hotkey', { ...token, ...args }, window) ?? '', /belongs to the system/)
  assert.match(
    judge('press_key', { ...token, key: 'r', modifiers: ['win'] }, window) ?? '',
    /system/,
  )
  assert.equal(judge('hotkey', { ...token, keys: ['cmd', 's'] }, window), undefined)
  assert.equal(judge('hotkey', { ...token, keys: ['cmd', '1'] }, window, chrome), undefined)
  assert.equal(judge('hotkey', { ...token, keys: ['command', 't'] }, window, chrome), undefined)
  assert.equal(
    judge('hotkey', { ...token, keys: ['ctrl', 't'] }, window, chrome, true, 'win32'),
    undefined,
  )
  for (const [tool, args] of [
    ['click', token],
    ['type_text', { ...token, text: 'x' }],
    ['press_key', { ...token, key: 'enter' }],
    ['hotkey', { ...token, keys: ['cmd', 'v'] }],
  ] as const)
    assert.match(judge(tool, args, window, chrome) ?? '', /only changes tabs/)
})

test('an app is named by what the system says of its process', async () => {
  const mac = async (command: string) =>
    command === 'ps'
      ? '/System/Applications/TextEdit.app/Contents/MacOS/TextEdit'
      : 'com.apple.TextEdit'

  assert.deepEqual((await grantedAppOfPid(7, 'darwin', mac))?.grant, {
    bundle_id: 'com.apple.TextEdit',
  })
  assert.deepEqual(
    (await grantedAppOfPid(7, 'win32', async () => 'C:\\Windows\\System32\\notepad.exe'))?.grant,
    { executable: 'C:\\Windows\\System32\\notepad.exe' },
  )
  assert.deepEqual(
    (await grantedAppOfPid(7, 'win32', async () => 'C:\\Office\\program\\soffice.bin'))?.grant,
    { executable: 'C:\\Office\\program\\soffice.bin' },
  )
  assert.equal(await grantedAppOfPid(7, 'darwin', async () => '/usr/bin/login'), null)
  assert.equal(await grantedAppOfPid(7, 'win32', async () => ''), null)
  assert.equal(
    await grantedAppOfPid(7, 'win32', async () => {
      throw new Error('gone')
    }),
    null,
  )
})

test('a launch is resolved against the installed apps', () => {
  const apps = [
    {
      name: 'Notepad',
      launch_path: 'C:\\Windows\\notepad.exe',
      bundle_id: 'C:\\Windows\\notepad.exe',
    },
    { name: 'Calculator', bundle_id: 'Microsoft.Calc_8wek!App', launch_path: 'shell:AppsFolder' },
  ]

  assert.deepEqual(listedApp({ name: 'notepad' }, apps, 'win32')?.launch, {
    path: 'C:\\Windows\\notepad.exe',
  })
  assert.deepEqual(listedApp({ name: 'Calculator' }, apps, 'win32')?.launch, {
    bundle_id: 'Microsoft.Calc_8wek!App',
  })
  assert.equal(listedApp({ name: 'Nope' }, apps, 'win32'), null)
  const unnamed = { name: null, bundle_id: null, launch_path: null }

  assert.ok(listedApp({ name: 'notepad' }, [unnamed, ...apps], 'win32'))
  assert.equal(listedApp({ bundle_id: 'null' }, [unnamed], 'win32'), null)
  assert.deepEqual(
    listedApp(
      { name: 'TextEdit' },
      [{ name: 'TextEdit', bundle_id: 'com.apple.TextEdit' }],
      'darwin',
    )?.launch,
    { bundle_id: 'com.apple.TextEdit' },
  )
})

test('a program that carries a terminal takes no input, whatever the system calls it', () => {
  for (const name of [
    ...['wezterm-gui.exe', 'Code - Insiders.exe', 'idea64.exe', 'pycharm64.exe', 'studio64.exe'],
    ...['devenv.exe', 'VSCodium.exe', 'putty.exe', 'MobaXterm.exe', 'webstorm64.exe'],
    ...['Antigravity', 'VSCodium', 'Kiro', 'Trae', 'Termius', 'Rio', 'PyCharm Community Edition'],
    ...[
      'ttermpro.exe',
      'Docker Desktop.exe',
      'Sublime Text',
      'Royal TSX',
      'mstsc.exe',
      'TeamViewer_Desktop.exe',
      'VNC Viewer',
      'python3.13',
      'pythonw3.13',
      'WindowsTerminalPreview',
      'Windsurf - Next',
      'Windows App',
    ],
  ])
    assert.match(appRefusal({ name }) ?? '', /local_exec/, name)
  for (const name of ['notepad.exe', 'EXCEL.EXE', 'soffice.bin', 'Numbers', 'Slack.exe'])
    assert.equal(appRefusal({ name }), undefined, name)
  const token = { element_token: 's1:1', text: 'whoami' }

  assert.match(
    judge(
      'type_text',
      token,
      seen({ 's1:1': { role: 'Edit' }, 's1:2': { label: 'Terminal 1, bash' } }),
    ) ?? '',
    /local_exec/,
  )
})

test('a filtered or cut read never says the app has no focus to tell', () => {
  const facts = { degraded_reason: 'msaa_fallback_partial: x' }

  assert.equal(seenWindow(facts, true, 'win32').noFocus, true)
  assert.equal(seenWindow(facts, false, 'win32').noFocus, false)
  assert.equal(seenWindow({ ...facts, truncated: true }, true, 'win32').noFocus, false)
  assert.equal(seenWindow(facts, true, 'darwin').noFocus, false)
})

test('a named press accepts a whole native reading but not a filtered or cut one', () => {
  const args = { element_token: 's1:1' }
  const elements = [{ ...args, role: 'Button', label: 'Next' }]

  for (const platform of ['darwin', 'win32'] as const) {
    const degraded_reason = platform === 'win32' ? 'msaa_fallback_partial' : undefined
    const facts = { elements, elements_complete: false, degraded_reason }
    const press = (view: SeenWindow) => judge('click', args, view, editor, false, platform)

    assert.equal(press(seenWindow(facts, true, platform)), undefined)
    assert.match(press(seenWindow(facts, false, platform)) ?? '', /get_window_state/)
    assert.match(
      press(seenWindow({ ...facts, truncated: true }, true, platform)) ?? '',
      /get_window_state/,
    )
  }
})

test('on a Mac, whose driver never says complete, a whole read is enough for a point', () => {
  const facts = {
    elements_complete: false,
    elements: [{ element_token: 's1:1', role: 'AXButton' }],
  }
  const click = (window: SeenWindow) => judge('click', { x: 5, y: 5 }, window)
  const password = { element_token: 's1:2', role: 'AXTextField', subrole: 'AXSecureTextField' }

  assert.equal(click(seenWindow(facts, true, 'darwin')), undefined)
  assert.match(click(seenWindow(facts, false, 'darwin')) ?? '', /get_window_state/)
  assert.match(
    click(seenWindow({ ...facts, truncated: true }, true, 'darwin')) ?? '',
    /get_window_state/,
  )
  assert.match(click(seenWindow(facts, true, 'win32')) ?? '', /get_window_state/)
  assert.match(
    click(seenWindow({ ...facts, elements: [...facts.elements, password] }, true, 'darwin')) ?? '',
    /element_token/,
  )
})

test('on Windows cmd is the Windows key', () => {
  const window = seen({ 's1:1': { role: 'Edit' } })

  for (const key of ['win', 'cmd', 'command'])
    assert.match(
      judge('hotkey', { element_token: 's1:1', keys: [key, 'r'] }, window, editor, true, 'win32') ??
        '',
      /system/,
      key,
    )
})

test('a point is refused where the window has a place only the person fills in', () => {
  const locked = seen({
    's1:1': { role: 'Edit', is_password: true },
    's1:2': { role: 'Button', label: 'Help' },
  })

  assert.match(judge('click', { x: 5, y: 5 }, locked) ?? '', /element_token/)
  assert.match(judge('click', { x: 5, y: 5 }) ?? '', /get_window_state/)
  const part = seen({ 's1:1': { role: 'Edit' } }, { complete: false })

  assert.match(judge('click', { x: 5, y: 5 }, part) ?? '', /get_window_state/)
  assert.equal(judge('click', { element_token: 's1:2' }, locked), undefined)
  assert.equal(judge('click', { x: 5, y: 5 }, seen({ 's1:1': { role: 'Edit' } })), undefined)
})

test('a store app on Windows is the one inside the shared frame', async () => {
  const frame = 'C:\\Windows\\System32\\ApplicationFrameHost.exe'
  const settings = 'C:\\Windows\\ImmersiveControlPanel\\SystemSettings.exe'
  const exec = async (_: string, args: string[]) =>
    args.at(-1)?.includes('FindWindowEx') ? settings : frame
  const found = await grantedAppOfPid(9, 'win32', exec, 77)

  assert.deepEqual(found?.grant, { executable: settings })
  assert.match(appRefusal(found?.app ?? {}) ?? '', /never changes/)
  assert.equal(await grantedAppOfPid(9, 'win32', exec), null)
  assert.equal(await grantedAppOfPid(9, 'win32', async () => frame, 77), null)
})
