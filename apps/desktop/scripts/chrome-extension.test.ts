import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { Window } from 'happy-dom'

import { EXTENSION_ID } from '../electron/main/mexerica/chrome-agent/pairing.ts'
import { validChromeArgs } from '../src/mexerica/chrome-agent/arguments.ts'

import type { ChromeCommand } from '../src/mexerica/chrome-agent/contract.ts'

function replaceGlobal(
  t: { after: (callback: () => void) => void },
  key: string,
  value: unknown,
): void {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)

  Object.defineProperty(globalThis, key, { configurable: true, value })
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  })
}

test('the MV3 package fixes its identity and requests only the intended browser permissions', () => {
  const manifest = JSON.parse(
    readFileSync(new URL('../chrome-extension/manifest.json', import.meta.url), 'utf8'),
  ) as {
    key: string
    manifest_version: number
    permissions: string[]
    host_permissions: string[]
  }
  const id = createHash('sha256')
    .update(Buffer.from(manifest.key, 'base64'))
    .digest('hex')
    .slice(0, 32)
    .replace(/[\da-f]/g, (digit) => 'abcdefghijklmnop'[Number.parseInt(digit, 16)])

  assert.equal(id, EXTENSION_ID)
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.host_permissions, ['http://127.0.0.1/*'])
  assert.deepEqual(manifest.permissions, [
    'tabs',
    'tabGroups',
    'scripting',
    'storage',
    'webNavigation',
    'alarms',
  ])
  assert.equal(validChromeArgs('chrome_click', { element: '#anything' }), false)
  assert.equal(validChromeArgs('chrome_read', { tab: 123 }), false)
  assert.equal(validChromeArgs('chrome_read', { tab: 'opaque', selector: 'input' }), false)
})

test('the content script masks protected fields and reclassifies before click, type and key input', async (t) => {
  const window = new Window()
  const supported = [
    'document',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLButtonElement',
    'HTMLTextAreaElement',
    'HTMLSelectElement',
    'HTMLLabelElement',
    'InputEvent',
    'KeyboardEvent',
    'NodeFilter',
  ] as const

  for (const key of supported) replaceGlobal(t, key, window[key])
  Object.defineProperty(window.Element.prototype, 'checkVisibility', { value: () => true })
  window.document.body.innerHTML = `
    <label>New password <input type="password" value="PW_SENTINEL"></label>
    <input autocomplete="one-time-code" value="OTP_SENTINEL">
    <fieldset><legend>Verification code</legend><input maxlength="1" value="J"><input value="Q"></fieldset>
    <input autocomplete="cc-number" value="CARD_SENTINEL">
    <input aria-label="CVV" value="CVV_SENTINEL">
    <input type="hidden" value="HIDDEN_SENTINEL">
    <textarea aria-label="API token">TOKEN_SENTINEL</textarea>
    <span contenteditable aria-label="private key">KEY_SENTINEL</span>
    <p>Copy of PW_SENTINEL</p>
    <input id="safe" aria-label="Description" value="ordinary">
  `
  const { readDocument, typeInto, clickElement, pressKey } =
    await import('../chrome-extension/content-dom.ts')
  const refs = new Map<string, Element>()
  const entries = readDocument(refs, 100, () => false)
  const serialized = JSON.stringify(entries)

  for (const sentinel of ['PW', 'OTP', 'CARD', 'CVV', 'HIDDEN', 'TOKEN', 'KEY'])
    assert.ok(!serialized.includes(`${sentinel}_SENTINEL`))
  assert.equal(entries.filter((entry) => entry.sensitive).length, 9)
  assert.ok(
    entries
      .filter((entry) => entry.sensitive)
      .every((entry) => entry.text === '[REDACTED]' && !entry.editable),
  )
  const safe = [...refs.values()].find((element) => element.id === 'safe') as HTMLInputElement
  const ref = { tab: 'tab', frame: 'frame', document: 'document', revision: 1, ref: 'ref' }

  assert.equal(typeInto(safe, { element: ref, text: ' new' }).ok, true)
  assert.equal(safe.value, 'ordinary new')
  safe.type = 'password'
  assert.deepEqual(typeInto(safe, { element: ref, text: 'blocked' }), {
    ok: false,
    code: 'SENSITIVE_FIELD',
  })
  assert.equal(clickElement(safe).ok, false)
  assert.equal(pressKey(safe, { element: ref, key: 'Enter' }).ok, false)
  assert.equal(safe.value, 'ordinary new')
})

test('a key runs the action the browser would run for it', async (t) => {
  const window = new Window()
  const supported = [
    'document',
    'getSelection',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLButtonElement',
    'HTMLTextAreaElement',
    'HTMLSelectElement',
    'HTMLLabelElement',
    'KeyboardEvent',
  ] as const

  for (const key of supported) replaceGlobal(t, key, window[key])
  Object.defineProperty(window.Element.prototype, 'checkVisibility', { value: () => true })
  const edits: unknown[][] = []

  Object.defineProperty(window.document, 'execCommand', {
    value: (command: string, _ui?: boolean, value?: string) => {
      edits.push(value === undefined ? [command] : [command, value])

      return true
    },
  })
  Object.defineProperty(window.Selection.prototype, 'modify', { value: () => {} })
  window.document.body.innerHTML = `
    <form id="search"><input id="query"><button>Search</button></form>
    <form id="single"><input id="only"></form>
    <form id="login"><input id="user"><input type="password"><button>Sign in</button></form>
    <textarea id="text"></textarea>
    <button id="plain" type="button">Open</button>
  `
  const { pressKey } = await import('../chrome-extension/content-dom.ts')
  const ref = { tab: 'tab', frame: 'frame', document: 'document', revision: 1, ref: 'ref' }
  const byId = (id: string) => document.getElementById(id) as HTMLElement
  const press = (id: string, key: string, modifiers?: string[]) =>
    pressKey(byId(id), { element: ref, key, modifiers })
  const submitted: string[] = []
  let clicks = 0
  let keyCode = 0

  document.addEventListener('submit', (event) => {
    event.preventDefault()
    submitted.push((event.target as HTMLElement).id)
  })
  byId('plain').addEventListener('click', () => clicks++)
  byId('text').addEventListener('keydown', (event) => {
    keyCode = event.keyCode
  })

  assert.deepEqual(press('query', 'Enter'), { ok: true })
  assert.deepEqual(press('only', 'enter'), { ok: true })
  assert.deepEqual(submitted, ['search', 'single'])
  assert.deepEqual(press('user', 'Enter'), { ok: false, code: 'SENSITIVE_FIELD' })
  assert.deepEqual(submitted, ['search', 'single'])

  press('plain', 'enter')
  press('plain', 'Space')
  assert.equal(clicks, 2)

  press('text', 'Enter')
  assert.equal(keyCode, 13)
  press('text', 'backspace')
  press('text', 'Delete')
  press('text', 'space')
  press('text', 'x')
  press('text', 'x', ['command'])
  press('text', 'ArrowLeft')
  const expected = [
    ['insertText', '\n'],
    ['delete'],
    ['forwardDelete'],
    ['insertText', ' '],
    ['insertText', 'x'],
  ]

  assert.deepEqual(edits, expected)

  byId('text').addEventListener('keydown', () => byId('user').focus(), { once: true })
  press('text', 'x')
  byId('text').addEventListener('keydown', (event) => event.preventDefault(), { once: true })
  press('text', 'x')
  assert.deepEqual(edits, expected)
})

test('extension-owned tabs are inactive, scoped, and relinquished by Stop or group removal', async (t) => {
  const noListeners = { addListener: () => {} }
  let groupListener: ((id: number, change: object, tab: object) => void) | undefined
  const tabs = new Map([[99, { id: 99, groupId: -1, windowId: 1, incognito: false }]])
  const writes: unknown[] = []
  const mockChrome = {
    permissions: { contains: async () => true, onRemoved: noListeners },
    windows: { getLastFocused: async () => ({ id: 1, incognito: false }) },
    tabs: {
      create: async (value: object) => {
        writes.push(value)
        const tab = { id: 100, groupId: -1, windowId: 1, incognito: false }

        tabs.set(tab.id, tab)

        return tab
      },
      group: async () => {
        const tab = tabs.get(100)

        if (tab) tab.groupId = 12

        return 12
      },
      get: async (id: number) => tabs.get(id),
      update: async (id: number, update: object) => {
        writes.push([id, update])

        return tabs.get(id)
      },
      sendMessage: async () => ({ ok: true }),
      onUpdated: {
        addListener: (listener: typeof groupListener) => {
          groupListener = listener
        },
      },
      onDetached: noListeners,
      onRemoved: noListeners,
      onReplaced: noListeners,
    },
    tabGroups: {
      update: async (id: number, args: object) => {
        writes.push([id, args])
      },
    },
    webNavigation: {
      onBeforeNavigate: noListeners,
      onCommitted: noListeners,
      onHistoryStateUpdated: noListeners,
      onReferenceFragmentUpdated: noListeners,
    },
  }

  replaceGlobal(t, 'chrome', mockChrome)
  const { BrowserControl } = await import('../chrome-extension/browser-control.ts')
  const control = new BrowserControl(async () => {})
  const policy = {
    allowedOrigins: ['https://example.test'],
    blockedOrigins: [],
    allowLocalNetwork: false,
  }
  const scope = {
    version: 1,
    id: randomUUID(),
    connectionId: 'connection',
    leaseId: 'lease',
    session: 'session',
    turn: 'turn',
    sequence: 1,
    deadline: Date.now() + 10_000,
  } as const
  const opened = await control.execute(
    {
      ...scope,
      tool: 'chrome_open',
      arguments: { url: 'https://example.test' },
    },
    policy,
  )

  assert.equal(opened.ok, true)
  assert.deepEqual(writes[0], { active: false, windowId: 1, url: 'about:blank' })
  assert.equal(control.tabs.get(99), undefined)
  assert.deepEqual(control.tabs.list({ session: 'other', leaseId: 'lease' }), [])
  const handle = control.tabs.get(100)?.handle

  assert.ok(handle)
  const personal: ChromeCommand = {
    ...scope,
    sequence: 2,
    tool: 'chrome_show',
    arguments: { tab: '99' },
  }

  assert.deepEqual(await control.execute(personal, policy), { ok: false, code: 'TAB_UNAVAILABLE' })
  groupListener?.(100, { groupId: -1 }, { id: 100, groupId: -1, incognito: false, windowId: 1 })
  assert.equal(control.tabs.get(100), undefined)
  assert.equal(
    (
      await control.execute(
        { ...scope, sequence: 3, tool: 'chrome_open', arguments: { url: 'https://example.test' } },
        policy,
      )
    ).ok,
    true,
  )
  control.release()
  assert.equal(control.tabs.get(100), undefined)
  assert.equal(tabs.has(100), true)
})

test('nested frames must match parent document IDs and each authorized origin', async () => {
  const { frameChain, allowedFrame } = await import('../chrome-extension/navigation.ts')
  const frames = [
    {
      frameId: 0,
      parentFrameId: -1,
      documentId: 'root',
      documentLifecycle: 'active',
      url: 'https://example.test/',
    },
    {
      frameId: 1,
      parentFrameId: 0,
      documentId: 'parent',
      parentDocumentId: 'root',
      documentLifecycle: 'active',
      url: 'https://blocked.test/',
    },
    {
      frameId: 2,
      parentFrameId: 1,
      documentId: 'leaf',
      parentDocumentId: 'parent',
      documentLifecycle: 'active',
      url: 'https://example.test/',
    },
  ]
  const leaf = frames[2]

  assert.equal(frameChain(frames, leaf)?.length, 3)
  assert.equal(frameChain(frames, { ...leaf, parentDocumentId: 'previous-parent' }), undefined)
  assert.equal(
    await allowedFrame(
      { allowedOrigins: ['https://example.test'], blockedOrigins: [], allowLocalNetwork: false },
      frames,
      leaf,
      'chrome_read',
    ),
    false,
  )
})

test('localized credential labels block input while short OTP values preserve ordinary page text', async (t) => {
  const window = new Window()
  const globals = [
    'document',
    'HTMLElement',
    'HTMLInputElement',
    'HTMLButtonElement',
    'HTMLTextAreaElement',
    'HTMLSelectElement',
    'HTMLLabelElement',
    'InputEvent',
    'NodeFilter',
  ] as const

  for (const key of globals) replaceGlobal(t, key, window[key])
  Object.defineProperty(window.Element.prototype, 'checkVisibility', { value: () => true })
  window.document.body.innerHTML = `
    <input id="local-pw" aria-label="Senha" value="LOCAL_PW">
    <input aria-label="Código de verificação" value="3">
    <input placeholder="Contraseña" value="PASSWORD_ES">
    <input name="clave_de_acceso" value="KEY_ES">
    <input id="access_token" value="TOKEN_VALUE">
    <input aria-label="Cartão" value="CARD_PT">
    <input placeholder="Tarjeta" value="CARD_ES">
    <input name="vencimento" value="EXPIRY_PT">
    <input aria-label="Validade" value="VALID_PT">
    <input placeholder="Vencimiento" value="EXPIRY_ES">
    <input id="postal" aria-label="Código postal" value="POST_CODE">
    <input name="cep" value="LOCAL_POST_CODE">
    <input name="codigo_de_cupom" value="COUPON_CODE">
    <input id="codigo-de-produto" value="PRODUCT_CODE">
    <input name="codigoDeCupon" value="COUPON_ES">
    <input name="codigoDeProducto" value="PRODUCT_ES">
    <p>3 contas</p>
    <p>Copied TOKEN_VALUE</p>
  `
  const { readDocument, typeInto } = await import('../chrome-extension/content-dom.ts')
  const entries = readDocument(new Map(), 20, () => false)
  const serialized = JSON.stringify(entries)
  const input = window.document.querySelector('#local-pw') as unknown as Element

  assert.equal(entries.filter((entry) => entry.sensitive).length, 10)
  assert.ok(serialized.includes('3 contas'))
  for (const value of [
    'LOCAL_PW',
    'PASSWORD_ES',
    'KEY_ES',
    'TOKEN_VALUE',
    'CARD_PT',
    'CARD_ES',
    'EXPIRY_PT',
    'VALID_PT',
    'EXPIRY_ES',
  ])
    assert.ok(!serialized.includes(value))
  const postal = window.document.querySelector('#postal') as unknown as Element

  assert.equal(
    typeInto(postal, {
      element: { tab: 'tab', frame: 'frame', document: 'document', revision: 1, ref: 'ref' },
      text: '12345',
    }).ok,
    true,
  )
  assert.deepEqual(
    typeInto(input, {
      element: { tab: 'tab', frame: 'frame', document: 'document', revision: 1, ref: 'ref' },
      text: 'blocked',
    }),
    { ok: false, code: 'SENSITIVE_FIELD' },
  )
})
