// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, StrictMode, useState } from 'react'

import type { RuntimeInstance, RuntimeQuota } from '../../../types/runtime'
import type { ComposerSend } from './composerMentionChips'
import type { ModelControl } from './ModelSelector'
import type { ReactNode } from 'react'

const noop = () => 0
const dom = new Window({ url: 'https://composer.test/' })
const globals: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  KeyboardEvent: dom.KeyboardEvent,
  MouseEvent: dom.MouseEvent,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const runtime = {
  id: 'local_u_mac_codex',
  label: 'Codex',
  provider: 'codex',
  kind: 'local',
  status: 'active',
  local: {
    deviceId: 'mac',
    ownerUserId: 'u',
    deviceLabel: 'Work laptop',
    signedIn: true,
    online: true,
  },
} satisfies RuntimeInstance
const windowUsage = {
  id: 'secondary',
  label: 'Weekly',
  usedPercent: 8,
  resetsAt: '2099-01-01T00:00:00Z',
}
const quota: RuntimeQuota = {
  runtimeId: runtime.id,
  provider: 'codex',
  fetchedAt: '2026-01-01',
  plan: 'Plus',
  available: true,
  windows: [windowUsage],
}
const control = { value: runtime, options: [runtime], quotas: new Map([[runtime.id, quota]]) }
const picker: ModelControl = {
  runtimeId: runtime.id,
  open: false,
  setOpen: noop,
  refresh: noop,
  select: noop,
  loading: false,
  saving: false,
  slow: false,
  data: {
    status: 'ready',
    options: [
      {
        kind: 'model',
        id: 'model',
        name: 'Model',
        currentValue: 'astra',
        options: [
          { value: 'astra', name: 'OpenAI/Astra' },
          { value: 'small', name: 'OpenAI/Small' },
        ],
      },
      {
        kind: 'effort',
        id: 'effort',
        name: 'Effort',
        currentValue: 'medium',
        options: [
          { value: 'medium', name: 'Medium' },
          { value: 'high', name: 'High' },
        ],
      },
    ],
  },
}
const session = { sessionId: 'chat', teamId: 'team', runtimeId: runtime.id }
const idle = {
  schemaVersion: 2,
  state: 'idle',
  phase: 'idle',
  epoch: 'outer',
  providerEpoch: 'inner',
  actions: { send: true, cancel: false, steer: false },
  contextUsage: { model: 'astra', usedTokens: 409200, limitTokens: 1000000 },
} as const
const cli = { installed: true, loggedIn: true, apiKey: false }
const local = {
  deviceId: 'mac',
  userId: 'u',
  agents: { codex: { cli }, 'claude-code': { cli: null }, opencode: { cli: null } },
}
const voice = mock(noop)
const stop = mock(noop)
const send = mock(() => true)
const bypass = { active: false, onSelect: mock(noop) }
const common = { runtimeControl: control, onSend: send, onStop: stop }
const chat = { ...common, modelSession: session, runtimeState: idle }

// Skip the greeting animation. happy-dom rejects its cancellation on StrictMode remount.
mock.module('./homeAnimation', () => ({
  AgentHomeAnimation: () => null,
  DelayedPanelReveal: ({ children }: { children: ReactNode }) => children,
}))
mock.module('../../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => local }))
mock.module('../../../hooks/useAgentUpdates', () => ({ useAgentUpdates: () => new Map() }))
mock.module('./useVoiceDictation', () => ({
  useVoiceDictation: () => ({ available: true, phase: { kind: 'idle' }, start: voice }),
}))
Object.assign(window, {
  api: {
    agentGetSessionConfig: async () => picker.data,
    attachmentDirectoryPaths: async () => [],
    mexericaVoiceCapabilities: async () => ({
      version: 1,
      keys: [],
      call: [],
      realtime: [],
      stt: [],
      tts: [],
      speechVoices: [],
    }),
    localRuntimeRefreshModels: async () => true,
  },
})
const { createRoot } = await import('react-dom/client')
const { Composer } = await import('./Composer')
const { useLocalPromptSeed } = await import('../visualize/visualizePromptContext')
const { FirstTaskExample } = await import('../../../mexerica/berga/FirstTaskExample')
const { EMPTY_CREDENTIAL_ACCESS, EMPTY_CREDENTIAL_OPTIONS } = await import('./constants')
const { MexericaLiveCall } = await import('../../../mexerica/voice/live-call/LiveCall')
const { AgentHomePage } = await import('./AgentHomePage')
const { AnswerField } = await import('./AnswerField')
const { ComposerPlan } = await import('./ComposerPlan')
const { ownsPermissionMode } = await import('./permissionModeMenu')
const { setAttachmentDragData } = await import('./attachmentDrag')
const { claimComposerDrafts, clearComposerDrafts, loadComposerDraft, saveComposerDraft } =
  await import('./composerDrafts')
const { insertTextIntoEditor } = await import('./composerSerialize')
const { mentionedChips } = await import('./messageMentionText')
const { useComposerActions } = await import('./useComposerActions')
const { useComposerState } = await import('./useComposerState')

async function mount(ui: ReactNode) {
  const host = document.createElement('div')

  document.body.append(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const root = createRoot(host)
  const render = async (node: ReactNode) =>
    act(async () => {
      root.render(
        <StrictMode>
          <QueryClientProvider client={client}>{node}</QueryClientProvider>
        </StrictMode>,
      )
    })

  await render(ui)
  const close = async () => {
    await act(async () => root.unmount())
    client.clear()
    host.remove()
  }

  return { host, render, close }
}

for (const surface of ['Chat', 'Home', 'Berga']) {
  test(`${surface} keeps sending inside the card and model settings underneath`, async () => {
    const home = surface === 'Home'
    const permissions = ownsPermissionMode({ sessionId: surface, berga: surface === 'Berga' })
      ? bypass
      : undefined
    const credentialSelector =
      surface === 'Berga'
        ? undefined
        : {
            value: EMPTY_CREDENTIAL_ACCESS,
            options: EMPTY_CREDENTIAL_OPTIONS,
            saving: false,
            onOpen: noop,
            onChange: noop,
          }
    const { host, close } = await mount(
      home ? (
        <AgentHomePage
          {...common}
          credentialSelector={credentialSelector}
          newConversationModelControl={picker}
          bypassControl={permissions}
        />
      ) : (
        <Composer {...chat} credentialSelector={credentialSelector} bypassControl={permissions} />
      ),
    )

    try {
      const box = host.querySelector('.composer-surface')

      assert.ok(box)
      const settings = box.nextElementSibling

      assert.ok(settings)
      const card = box.querySelector('.composer-two-lines')
      const [text, footer] = [card?.firstElementChild, card?.lastElementChild]

      assert.ok(text?.querySelector('[aria-label="Message"]'), 'the text comes first')
      assert.ok(footer && footer !== text)
      assert.equal(footer.firstElementChild?.getAttribute('aria-label'), 'Add attachment')
      for (const label of ['Add attachment', 'Voice input', 'Send'])
        assert.ok(footer.querySelector(`[aria-label="${label}"]`), label)
      const model = settings.querySelector('[data-model-chip]')

      assert.equal(model?.getAttribute('aria-label'), 'Model settings: Astra Medium')
      assert.ok(model?.querySelector('svg'))
      assert.ok(settings.querySelector('[data-quick-effort]'))
      const meter = footer.querySelector('[role=meter]')

      assert.equal(meter?.children.length, 8)
      assert.equal(meter?.getAttribute('aria-valuenow'), '92')
      assert.match(
        meter?.parentElement?.getAttribute('aria-label') ?? '',
        /Codex.*Plus.*Week.*92% left.*resets in/,
      )
      assert.ok(footer.querySelector('[data-keep]'))
      assert.equal(
        Boolean(footer.querySelector('[aria-label="Authorization mode"]')),
        surface !== 'Berga',
      )
      for (const label of ['Credentials', 'Computers']) {
        assert.equal(Boolean(footer.querySelector(`[aria-label="${label}"]`)), surface !== 'Berga')
      }
      const ring = settings.querySelector('[aria-label*="conversation space used"]')

      assert.equal(Boolean(ring), !home)
      if (!home) {
        assert.equal(ring?.querySelectorAll('circle').length, 2)
        assert.equal(
          ring?.getAttribute('aria-label'),
          '41% of the conversation space used. 590,800 left of 1,000,000.',
        )
        assert.equal(ring?.getAttribute('tabindex'), '0')
      }
    } finally {
      await close()
    }
  })
}

test('Inbox replies keep dictation and submit together without inventing a session', async () => {
  const answer = mock(noop)
  const { host, close } = await mount(
    <AnswerField text="Proceed" onText={noop} onSend={answer} onClose={noop} />,
  )

  try {
    const form = host.querySelector('form.composer-surface')

    assert.ok(form?.querySelector('input'))
    assert.ok(form.querySelector('[aria-label="Voice input"]'))
    await act(async () => form.querySelector<HTMLButtonElement>('[type=submit]')?.click())
    assert.deepEqual(answer.mock.calls, [['Proceed']])
  } finally {
    await close()
  }
})

test('the meter rejects API accounts, unrelated, invalid and monetary windows, including stale data', async () => {
  const { host, render, close } = await mount(null)
  const show = async (patch: Partial<RuntimeQuota>, model?: string) => {
    const value = { ...runtime, provider: patch.provider ?? 'codex' }

    await render(
      <ComposerPlan
        control={{
          value,
          model,
          options: [value],
          quotas: new Map([[value.id, { ...quota, ...patch }]]),
        }}
        open={false}
        onOpen={noop}
      />,
    )

    return host.querySelector('[role=meter]')?.getAttribute('aria-valuenow')
  }

  try {
    assert.equal(await show({}), '92')
    assert.equal(
      await show({
        windows: [windowUsage, { ...windowUsage, id: 'primary', label: '5-hour', usedPercent: 92 }],
      }),
      '8',
    )
    assert.ok(host.querySelector('button.text-warning'))

    const go = { provider: 'opencode', plan: 'go' } as const

    assert.equal(await show(go, 'openrouter/other'), undefined)
    assert.equal(await show(go, 'opencode-go/kimi'), '92')
    cli.apiKey = true
    assert.equal(await show({}), undefined)
    cli.apiKey = false
    for (const patch of [
      { plan: undefined },
      { plan: 'API key' },
      { plan: 'pay-as-you-go' },
      { runtimeId: 'another' },
      { available: false },
      { offline: true },
      { windows: [] },
      { windows: [{ ...windowUsage, usedPercent: NaN }] },
      { windows: [{ ...windowUsage, remainingUsd: 1 }] },
      { windows: [{ ...windowUsage, id: 'free_credit' }] },
    ]) {
      assert.equal(await show(patch), undefined, JSON.stringify(patch))
    }
    assert.equal(
      await show({
        provider: 'claude-code',
        plan: undefined,
        windows: [{ ...windowUsage, id: 'seven_day', usedPercent: 100 }],
      }),
      '0',
    )
  } finally {
    cli.apiKey = false
    await close()
  }
})

test('a dropped attachment and the editor reach Send, and voice and Stop remain wired', async () => {
  const drop = { current: null as ((data: DataTransfer) => void) | null }
  const { host, render, close } = await mount(<Composer {...chat} dropRegisterRef={drop} />)

  try {
    const data = new DataTransfer()

    setAttachmentDragData(data, ['/project/composer.txt'])
    await act(async () => drop.current?.(data))
    assert.ok(host.querySelector('.composer-surface [data-attachment-path]'))
    const editor = host.querySelector<HTMLElement>('[role=textbox]')

    assert.ok(editor)
    await act(async () => {
      editor.textContent = 'Review'
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Voice input"]')?.click(),
    )
    assert.equal(voice.mock.calls.length, 1)
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Send"]')?.click())
    assert.deepEqual(send.mock.calls[0]?.slice(0, 2), ['Review', ['/project/composer.txt']])
    await render(<Composer {...chat} canStop />)
    await act(async () => host.querySelector<HTMLButtonElement>('[title=Stop]')?.click())
    assert.equal(stop.mock.calls.length, 1)
  } finally {
    await close()
  }
  assert.equal(drop.current, null)
})
test('Cmd/Ctrl+Shift+V still sends a pasted secret to review instead of the editor', async () => {
  const secretLine = 'DATABASE_URL=postgres://ana:senha-ficticia@db.exemplo.com.br/app'

  for (const modifier of [{ metaKey: true }, { ctrlKey: true }]) {
    const { host, close } = await mount(<Composer {...chat} />)

    try {
      const editor = host.querySelector<HTMLElement>('[role=textbox]')

      assert.ok(editor)
      await act(async () => {
        editor.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'V',
            code: 'KeyV',
            shiftKey: true,
            bubbles: true,
            ...modifier,
          }),
        )
        const paste = new Event('paste', { bubbles: true, cancelable: true })

        Object.defineProperty(paste, 'clipboardData', {
          value: { files: [], items: [], getData: () => secretLine },
        })
        editor.dispatchEvent(paste)
      })
      assert.ok(!editor.textContent?.includes('senha-ficticia'))
      assert.equal(editor.textContent, '')
      assert.ok(
        Array.from(host.querySelectorAll('button')).some(
          (button) => button.textContent?.trim() === 'DATABASE_URL',
        ),
      )
    } finally {
      await close()
    }
  }
})

test('keyboard focus opens token and quota details and permissions remain selectable', async () => {
  const { host, close } = await mount(<Composer {...chat} bypassControl={bypass} />)

  try {
    for (const [selector, detail] of [
      ['[aria-label*="conversation space used"]', /590,800 left of 1,000,000/],
      ['button[aria-label*="92% left"]', /resets in/],
    ] as const) {
      const target = host.querySelector<HTMLElement>(selector)

      assert.ok(target)
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
        target.focus()
      })
      assert.match(document.querySelector('[data-base-ui-portal]')?.textContent ?? '', detail)
      await act(async () => {
        target.blur()
        await new Promise((resolve) => setTimeout(resolve, 300))
      })
    }
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[aria-label="Authorization mode"]')?.click(),
    )
    const full = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) =>
      item.textContent.includes('Full Access'),
    )

    assert.ok(full)
    await act(async () => full.click())
    assert.deepEqual(bypass.onSelect.mock.calls, [[true]])
  } finally {
    await close()
  }
})

test('the plan opens the runtime menu and can switch computers', async () => {
  const onSelect = mock(noop)
  const other = {
    ...runtime,
    id: 'other',
    provider: 'claude-code' as const,
    label: 'Claude Code',
    local: { ...runtime.local, deviceId: 'second', deviceLabel: 'Studio' },
  }
  const { host, close } = await mount(
    <Composer {...chat} runtimeControl={{ ...control, options: [runtime, other], onSelect }} />,
  )

  try {
    await act(async () =>
      host.querySelector<HTMLButtonElement>('button[aria-label*="92% left"]')?.click(),
    )
    assert.equal(host.querySelector('[data-keep]')?.getAttribute('aria-expanded'), 'true')
    assert.equal(onSelect.mock.calls.length, 0)
    const box = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) =>
      item.textContent.includes('Studio'),
    )

    assert.ok(box)
    await act(async () => box.click())
    const target = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) =>
      item.textContent.includes('Claude Code'),
    )

    assert.ok(target, 'missing runtime option')
    await act(async () => target.click())
    assert.equal(onSelect.mock.calls[0]?.[0], 'other')
  } finally {
    await close()
  }
})

test('the composer picker dispatches effort and model selections', async () => {
  const select = mock(noop)

  function Home() {
    const [open, setOpen] = useState(false)

    return (
      <Composer
        {...common}
        newChat
        newConversationModelControl={{ ...picker, select, open, setOpen }}
      />
    )
  }
  const { host, close } = await mount(<Home />)

  try {
    await act(async () => host.querySelector<HTMLButtonElement>('[data-model-chip]')?.click())
    const slider = document.querySelector<HTMLInputElement>('input[type=range]')

    assert.ok(slider)
    await act(async () => {
      slider.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    const small = [...document.querySelectorAll<HTMLElement>('[role=option]')].find((item) =>
      item.textContent.includes('Small'),
    )

    assert.ok(small)
    await act(async () => small.click())
    assert.deepEqual(
      select.mock.calls.map((call) => call[0]),
      [
        { configId: 'model', value: 'small' },
        { configId: 'effort', value: 'high' },
      ],
    )
  } finally {
    await close()
  }
})

test("a topic's fixed model shows why and takes no other choice", async () => {
  const select = mock(noop)

  function Topic() {
    const [open, setOpen] = useState(false)

    return (
      <Composer
        {...common}
        newChat
        newConversationModelControl={{ ...picker, select, open, setOpen }}
        modelLocked="This topic keeps the model it was started with."
      />
    )
  }
  const { host, close } = await mount(<Topic />)

  try {
    await act(async () => host.querySelector<HTMLButtonElement>('[data-model-chip]')?.click())
    assert.match(document.body.textContent, /This topic keeps the model it was started with\./)
    const small = [...document.querySelectorAll<HTMLElement>('[role=option]')].find((item) =>
      item.textContent.includes('Small'),
    )

    if (small) await act(async () => small.click())
    assert.deepEqual(select.mock.calls, [])
  } finally {
    await close()
  }
})

test('a channel can report a runtime without exposing its move menu', async () => {
  const { host, close } = await mount(
    <Composer {...common} runtimeControl={{ ...control, statusOnly: true }} />,
  )

  try {
    assert.ok(host.querySelector('[role=img][aria-label*="Work laptop"]'))
    assert.equal(host.querySelector('[data-keep]'), null)
    assert.equal(host.querySelector('button[aria-label*="92% left"]'), null)
    assert.equal(host.querySelector('[aria-label*="conversation space used"]'), null)
  } finally {
    await close()
  }
})

test('the live voice button stays beside dictation for a callable conversation', async () => {
  const { host, close } = await mount(
    <>
      <MexericaLiveCall
        tab={{
          id: 'chat',
          sessionId: session.sessionId,
          title: 'Chat',
          messages: [],
          streaming: false,
          connected: true,
          streamId: null,
          streamStartedAt: null,
          error: null,
          autoResumeAttempts: 0,
          credentialAccess: EMPTY_CREDENTIAL_ACCESS,
        }}
        panel={{ visible: true }}
      />
      <Composer {...chat} />
    </>,
  )

  try {
    const box = host.querySelector('.composer-surface')

    assert.ok(box?.querySelector('[aria-label="Voice input"]'))
    assert.ok(box.querySelector('[aria-label="Live voice"]'))
  } finally {
    await close()
  }
})

test('offline, Send itself keeps the message; an older server gets only text', async () => {
  const drop = { current: null as ((data: DataTransfer) => void) | null }
  let saved = false
  const onSend = mock(async (_text: string, _paths: string[]) => saved)
  const composer = (keeps?: 'all' | 'text') => (
    <Composer
      {...chat}
      onSend={onSend}
      dropRegisterRef={drop}
      outbox={{ isOffline: true, keeps }}
    />
  )
  const { host, render, close } = await mount(composer())
  const action = () => host.querySelector<HTMLButtonElement>('[aria-label^="Send"]')

  try {
    const editor = host.querySelector<HTMLElement>('[role=textbox]')

    assert.ok(editor)
    const type = async (text: string) => {
      await act(async () => {
        editor.textContent = text
        editor.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }

    await type('Send later')
    assert.ok(action()?.disabled)
    await render(composer('text'))
    assert.equal(action()?.disabled, false)
    await act(async () => action()?.click())
    assert.equal(editor.textContent, 'Send later', 'not written down, so the draft stays')
    saved = true
    await act(async () => action()?.click())
    assert.equal(onSend.mock.calls.at(-1)?.[0], 'Send later')
    assert.equal(editor.textContent, '')
    await type('Keep local')
    const data = new DataTransfer()

    setAttachmentDragData(data, ['/project/notes.txt'])
    await act(async () => drop.current?.(data))
    assert.ok(host.querySelector('.composer-surface [data-attachment-path]'))
    assert.ok(action()?.disabled)
    assert.equal(editor.textContent, 'Keep local')
    assert.equal(onSend.mock.calls.length, 2)
    await render(composer('all'))
    await act(async () => action()?.click())
    assert.deepEqual(onSend.mock.calls.at(-1)?.slice(0, 2), ['Keep local', ['/project/notes.txt']])
    assert.equal(editor.textContent, '')
  } finally {
    await close()
  }
})

test('the Berga order example prepares one editable starter and keeps attachments and drafts', async () => {
  const onSend = mock((_text: string, _paths: string[]) => true)
  const team = 'team-first-task'
  const sessionId = 'berga-first-task'
  const key = `${team}:${sessionId}`
  const warm = spyOn(window.api, 'agentGetSessionConfig')

  claimComposerDrafts('first-task-person')

  function Trial({ session = sessionId, queued = false }: { session?: string; queued?: boolean }) {
    const [composer, setComposer] = useState<HTMLDivElement | null>(null)
    const draftKey = `${team}:${session}`
    const prompt = useLocalPromptSeed(null, undefined, true, draftKey, !queued)

    return (
      <>
        {composer && (
          <FirstTaskExample
            key={draftKey}
            composer={composer}
            prepare={prompt.insertIntoEmpty ?? null}
          />
        )}
        <div ref={setComposer}>
          <Composer
            key={draftKey}
            {...common}
            onSend={onSend}
            draftKey={draftKey}
            pendingSeed={prompt.seed}
            onSeedConsumed={prompt.consumed}
            conversationLabel="Berga"
          />
        </div>
      </>
    )
  }

  const { host, render, close } = await mount(<Trial />)
  const editor = () => host.querySelector<HTMLElement>('[role=textbox]')!
  const button = (label: string) =>
    [...host.querySelectorAll('button')].find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent?.trim()) === label,
    )!
  const click = async (label: string) => {
    const item = button(label)

    assert.ok(item, label)
    await act(() => item.click())
  }
  const nextFrame = () =>
    act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())))

  try {
    await click('Organize customer orders')
    assert.equal(document.activeElement?.textContent, 'Fictional order for 20 kits')
    assert.match(host.textContent ?? '', /Example · nothing was sent/)
    await click('Back')
    assert.equal(document.activeElement, button('Organize customer orders'))
    await click('Organize customer orders')
    const ownOrder = button('Use my own order')

    await act(() => {
      ownOrder.click()
      ownOrder.click()
    })
    await nextFrame()
    assert.equal(
      editor().textContent,
      'Organize the order below, point out what’s missing, and suggest a reply.',
    )
    assert.equal(document.activeElement, editor())
    assert.equal(warm.mock.calls.length, 0)
    assert.equal(onSend.mock.calls.length, 0)
    await act(() => {
      editor().textContent = 'Organize my order for two shirts'
      editor().dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click('Send')
    assert.deepEqual(
      onSend.mock.calls.map((call) => call.slice(0, 2)),
      [['Organize my order for two shirts', []]],
    )

    await render(<Trial session="another" />)
    saveComposerDraft(key, { text: '', filePaths: ['/project/order.txt'], folderPaths: [] })
    await render(<Trial />)
    await click('Organize customer orders')
    await click('Use my own order')
    await nextFrame()
    assert.equal(editor().textContent, '')
    assert.ok(host.querySelector('[data-attachment-path]'))

    await render(<Trial session="another" />)
    saveComposerDraft(key, { text: 'Existing order draft', filePaths: [], folderPaths: [] })
    await render(<Trial />)
    await click('Organize customer orders')
    await click('Use my own order')
    await nextFrame()
    assert.equal(editor().textContent, 'Existing order draft')

    await render(<Trial session="waiting" queued />)
    await click('Organize customer orders')
    await click('Use my own order')
    await nextFrame()
    assert.equal(editor().textContent, '')
    assert.equal(document.activeElement, editor())
    assert.equal(onSend.mock.calls.length, 1)

    await render(<Trial session="skip" />)
    await click('Skip')
    assert.equal(document.activeElement, editor())
    assert.equal(host.querySelector('[data-berga-first-task]'), null)
    await render(<Trial session="escape" />)
    await click('Organize customer orders')
    await act(() =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }),
      ),
    )
    assert.equal(document.activeElement, editor())
    assert.equal(host.querySelector('[data-berga-first-task]'), null)
  } finally {
    await close()
    clearComposerDrafts()
    warm.mockRestore()
  }
})

test('a computer wait requires a click and clears only the accepted draft', async () => {
  const offlineRuntime = { ...runtime, local: { ...runtime.local, online: false } }
  const offline = { value: offlineRuntime, options: [offlineRuntime] }
  let complete: ((accepted: boolean) => void) | undefined
  const onSend = mock<ComposerSend>((_text, _files, _mentions, options) => {
    complete = options?.completeWait

    return true
  })
  const { host, close } = await mount(
    <Composer
      {...chat}
      runtimeControl={offline}
      onSend={onSend}
      outbox={{ isOffline: false, computerWait: true }}
    />,
  )

  try {
    const editor = host.querySelector<HTMLElement>('[aria-label="Message"]')

    assert.ok(editor)
    await act(async () => {
      editor.textContent = 'Hold this until the computer reconnects'
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const action = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === 'Send and wait for the computer to come back online',
    )

    assert.ok(action)
    assert.equal(onSend.mock.calls.length, 0)
    await act(async () => action.click())
    await act(async () => action.click())
    assert.equal(onSend.mock.calls.length, 1)
    assert.equal(onSend.mock.calls[0]?.[3]?.mode, 'computerWait')
    assert.equal(editor.textContent, 'Hold this until the computer reconnects')
    await act(async () => complete?.(true))
    assert.equal(editor.textContent, '')
  } finally {
    await close()
  }
})

function mentionChipNode(displayName: string, id: string) {
  const chip = document.createElement('span')

  chip.setAttribute('data-mention-user-id', id)
  chip.contentEditable = 'false'
  chip.textContent = `@${displayName}`

  return chip
}

test('an earlier held-send acknowledgement preserves a newly selected same-name teammate and clears only unchanged source drafts', async () => {
  const offlineRuntime = { ...runtime, local: { ...runtime.local, online: false } }
  const offline = { value: offlineRuntime, options: [offlineRuntime] }
  let complete: ((accepted: boolean) => void) | undefined
  const onSend = mock<ComposerSend>((_text, _files, _mentions, options) => {
    complete = options?.completeWait

    return true
  })
  const draftKey = 'test:wait-mention-swap'
  const secondKey = 'test:wait-switched-chat'

  claimComposerDrafts('u')
  saveComposerDraft(draftKey, { text: '', filePaths: [], folderPaths: [] })
  saveComposerDraft(secondKey, {
    text: 'Ask @Sam',
    filePaths: [],
    folderPaths: [],
    mentions: [{ id: 'sam-b', displayName: 'Sam' }],
    mentionSpans: [{ offset: 4, id: 'sam-b', displayName: 'Sam' }],
  })
  const { host, render, close } = await mount(
    <Composer
      {...chat}
      draftKey={draftKey}
      runtimeControl={offline}
      onSend={onSend}
      outbox={{ isOffline: false, computerWait: true }}
    />,
  )

  try {
    const editor = host.querySelector<HTMLDivElement>('[aria-label="Message"]')

    assert.ok(editor)
    const selectSam = async (id: string) =>
      act(async () => {
        editor.replaceChildren(document.createTextNode('Ask '), mentionChipNode('Sam', id))
        editor.dispatchEvent(new Event('input', { bubbles: true }))
      })

    await selectSam('sam-a')
    const action = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === 'Send and wait for the computer to come back online',
    )

    assert.ok(action)
    await act(async () => action.click())
    await selectSam('sam-b')
    window.dispatchEvent(new Event('pagehide'))
    await act(async () => complete?.(true))
    assert.deepEqual(mentionedChips(editor), [{ id: 'sam-b', displayName: 'Sam' }])
    assert.deepEqual(loadComposerDraft(draftKey)?.mentions, [{ id: 'sam-b', displayName: 'Sam' }])

    // Switching away before acknowledgement keeps destination draft and clears accepted source draft on return.
    await act(async () => action.click())
    await render(
      <Composer
        {...chat}
        draftKey={secondKey}
        runtimeControl={offline}
        onSend={onSend}
        outbox={{ isOffline: false, computerWait: true }}
      />,
    )
    assert.equal(editor.textContent, 'Ask @Sam')
    await act(async () => complete?.(true))
    assert.equal(editor.textContent, 'Ask @Sam')
    assert.equal(loadComposerDraft(secondKey)?.text, 'Ask @Sam')
    assert.equal(loadComposerDraft(draftKey), null)
    await render(
      <Composer
        {...chat}
        draftKey={draftKey}
        runtimeControl={offline}
        onSend={onSend}
        outbox={{ isOffline: false, computerWait: true }}
      />,
    )
    assert.equal(editor.textContent, '')

    // Plain @Sam prefix plus repeated same-name chips A, B, A retain exact identity through send & recovery.
    await act(async () => {
      editor.replaceChildren(
        document.createTextNode('@Sam: '),
        mentionChipNode('Sam', 'sam-a'),
        document.createTextNode(', '),
        mentionChipNode('Sam', 'sam-b'),
        document.createTextNode(', and '),
        mentionChipNode('Sam', 'sam-a'),
      )
      editor.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const sendWait = [...host.querySelectorAll('button')].find(
      (button) => button.textContent === 'Send and wait for the computer to come back online',
    )

    assert.ok(sendWait)
    await act(async () => sendWait.click())
    const sentMentions = onSend.mock.calls.at(-1)?.[2]

    assert.deepEqual(sentMentions, [
      { id: 'sam-a', displayName: 'Sam', offset: 6 },
      { id: 'sam-b', displayName: 'Sam', offset: 12 },
      { id: 'sam-a', displayName: 'Sam', offset: 22 },
    ])
    const recovered = document.createElement('div')

    insertTextIntoEditor(recovered, '@Sam: @Sam, @Sam, and @Sam', { mentions: sentMentions })
    assert.deepEqual(mentionedChips(recovered), [
      { id: 'sam-a', displayName: 'Sam' },
      { id: 'sam-b', displayName: 'Sam' },
      { id: 'sam-a', displayName: 'Sam' },
    ])
  } finally {
    await close()
    clearComposerDrafts()
  }
})

test('same-batch folder edit survives a pending held-send acknowledgement', async () => {
  let latest: {
    state: ReturnType<typeof useComposerState>
    actions: ReturnType<typeof useComposerActions>
  } | null = null
  let complete: ((accepted: boolean) => void) | undefined

  function Harness() {
    const state = useComposerState({
      hero: false,
      readOnly: false,
      streaming: false,
      autoFocus: false,
    })
    const actions = useComposerActions(state, {
      draftKey: 'test:batch-folder',
      readOnly: false,
      clearStoredDraft: noop,
      streaming: false,
      onSend: (_text, _files, _mentions, options) => {
        complete = options?.completeWait

        return true
      },
    })

    latest = { state, actions }

    return <div ref={state.ref} contentEditable />
  }

  const { close } = await mount(<Harness />)

  try {
    assert.ok(latest)
    await act(async () => {
      latest?.state.setFilePaths(['/project/dir'])
    })
    await act(async () => {
      latest?.actions.submit('computerWait')
    })
    assert.equal(typeof complete, 'function')
    await act(async () => {
      latest?.state.setFolderPaths(new Set(['/project/dir']))
      complete?.(true)
    })
    assert.deepEqual(latest?.state.filePaths, ['/project/dir'])
    assert.deepEqual([...(latest?.state.folderPaths ?? [])], ['/project/dir'])
  } finally {
    await close()
  }
})

test('a pending paste counts as an attached file in the composer and never enters the saved draft', async () => {
  const draftKey = 'test:pending-paste'
  const api = window.api as unknown as Record<string, unknown>
  const reads: PromiseWithResolvers<string[]>[] = []
  const onSend = mock((..._sent: Parameters<ComposerSend>) => true)

  api.getPathForFile = () => ''
  api.savePastedAttachments = () => {
    const read = Promise.withResolvers<string[]>()

    reads.push(read)

    return read.promise
  }
  claimComposerDrafts('test')
  const composer = (outbox?: Parameters<typeof Composer>[0]['outbox']) => (
    <Composer {...chat} onSend={onSend} draftKey={draftKey} outbox={outbox} />
  )
  const { host, render, close } = await mount(composer())
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)

  try {
    const editor = host.querySelector<HTMLDivElement>('[aria-label="Message"]')

    assert.ok(editor)
    assert.equal(button('Send')?.disabled, true)
    await act(async () => {
      insertTextIntoEditor(editor, 'caption')
      const event = new Event('paste', { bubbles: true, cancelable: true })

      Object.assign(event, {
        clipboardData: {
          files: [new File(['png'], 'shot.png', { type: 'image/png' })],
          items: [],
          getData: () => '',
        },
      })
      editor.dispatchEvent(event)
    })
    assert.ok(host.querySelector('[role="status"][aria-label="shot.png"]'))
    assert.equal(button('Send')?.disabled, false)
    await render(composer({ isOffline: true, keeps: 'text' }))
    assert.equal(button('Send')?.disabled, true)
    await render(composer())
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    const saved = loadComposerDraft(draftKey)

    assert.equal(saved?.text.trim(), 'caption')
    assert.deepEqual(saved?.filePaths, [])

    await act(async () => button('Send')?.click())
    assert.equal(button('Send')?.disabled, true)
    assert.equal(button('Send')?.getAttribute('aria-busy'), 'true')
    await act(async () => reads[0]?.reject(new Error('disk full')))
    assert.equal(onSend.mock.calls.length, 0)
    assert.equal(button('Send (Could not attach files)')?.disabled, true)
    assert.ok(button('Remove file shot.png'))
    await act(async () => button('Retry')?.click())
    await act(async () => reads[1]?.resolve(['/shot.png']))
    assert.equal(onSend.mock.calls.length, 0)
    await act(async () => button('Send')?.click())
    assert.deepEqual(
      onSend.mock.calls.map(([text, files]) => [text, files]),
      [['caption [Image #1]', ['/shot.png']]],
    )
  } finally {
    await close()
    clearComposerDrafts()
    delete api.getPathForFile
    delete api.savePastedAttachments
  }
})

// What each chat hands its composer: a Bot's chat or group lists no commands of the agent.
for (const [surface, props] of Object.entries({
  'a Bot chat or group': { runtimeState: undefined, modelSession: undefined },
  'a job or topic': {
    runtimeState: { ...idle, commands: [{ name: 'compact', description: 'Summarize' }] },
  },
  'a working AI': {
    runtimeState: { ...idle, state: 'active', actions: { ...idle.actions, send: false } },
  },
}))
  test(`/compact in ${surface} runs the action and sends no message`, async () => {
    const compact = mock(async () => ({ results: [{ sessionId: 'chat', result: 'compacted' }] }))

    Object.assign(window.api, { mexericaCompact: compact })
    send.mockClear()
    const { host, close } = await mount(
      <Composer {...chat} {...props} mentionScope={{ teamId: 'team', sessionId: 'chat' }} />,
    )
    const box = host.querySelector<HTMLElement>('[aria-label="Message"]')

    assert.ok(box)
    const type = async (text: string) =>
      act(async () => {
        box.textContent = text
        const node = box.firstChild

        if (node) window.getSelection()?.collapse(node, text.length)
        box.dispatchEvent(new Event('input', { bubbles: true }))
      })
    const press = async (key: string) =>
      act(async () => {
        box.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      })

    try {
      await type('/compact')
      await press('Enter')
      assert.deepEqual(compact.mock.calls, [['chat', 'team']])
      assert.equal(box.textContent, '')
      await type('/comp')
      await press('ArrowDown')
      await press('Enter')
      assert.equal(compact.mock.calls.length, 2)
      if (surface !== 'a working AI') {
        await type('/compact')
        await press('Escape')
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Send"]')?.click())
        assert.equal(compact.mock.calls.length, 3)
        assert.equal(send.mock.calls.length, 0)
        await type('what does /compact do?')
        await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Send"]')?.click())
        assert.equal(send.mock.calls.length, 1)
        assert.equal(compact.mock.calls.length, 3)
      } else assert.equal(send.mock.calls.length, 0)
    } finally {
      await close()
    }
  })

for (const kind of ['job', 'bot']) {
  test(`the ${kind} suggestion is a placeholder until right arrow accepts it without sending`, async () => {
    const first = 'Show me the latest changes'
    const replies =
      kind === 'bot' ? { teamId: 'team', id: 'last', options: [first, 'Compare them'] } : undefined
    const onSend = mock(() => true)
    const { host, close } = await mount(
      <Composer
        {...chat}
        onSend={onSend}
        draftKey={`inline-${kind}`}
        replies={replies}
        promptSuggestion={replies ? null : first}
      />,
    )

    try {
      const editor = host.querySelector<HTMLElement>('[role=textbox]')

      assert.ok(editor)
      assert.equal(editor.getAttribute('aria-placeholder'), first)
      assert.equal(editor.textContent, '')
      assert.ok(host.querySelector('[aria-label="Send"]')?.hasAttribute('disabled'))
      assert.ok(
        ![...host.querySelectorAll('button')].some((button) => button.textContent === first),
      )
      if (replies) assert.ok(host.textContent?.includes('Compare them'))
      const arrow = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      })

      await act(async () => {
        editor.focus()
        editor.dispatchEvent(arrow)
      })
      assert.equal(arrow.defaultPrevented, true)
      assert.equal(editor.textContent, first)
      const moveCaret = new KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
        cancelable: true,
      })

      await act(async () => {
        editor.dispatchEvent(moveCaret)
      })
      assert.equal(moveCaret.defaultPrevented, false)
      assert.equal(editor.textContent, first)
      assert.equal(onSend.mock.calls.length, 0)
    } finally {
      await close()
    }
  })
}

test('quick effort changes only effort without opening the model list', async () => {
  const select = mock(noop)
  const { host, close } = await mount(
    <Composer {...common} newChat newConversationModelControl={{ ...picker, select }} />,
  )

  try {
    await act(async () => host.querySelector<HTMLButtonElement>('[data-quick-effort]')?.click())
    assert.equal(document.querySelector('[aria-label="Search models"]'), null)
    const high = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((row) =>
      row.textContent.includes('High'),
    )

    assert.ok(high)
    await act(async () => high.click())
    assert.deepEqual(
      select.mock.calls.map((call) => call[0]),
      [{ configId: 'effort', value: 'high' }],
    )
  } finally {
    await close()
  }
})

test('Apply waits for the conversation model before writing the selected effort', async () => {
  const writes: string[] = []
  const original = window.api.agentSetSessionConfig

  window.api.agentSetSessionConfig = async (_session, _team, change) => {
    writes.push(change.configId)

    return {
      ...picker.data!,
      options: picker.data!.options.map((option) =>
        option.id === change.configId ? { ...option, currentValue: change.value } : option,
      ),
    }
  }
  const { host, close } = await mount(
    <Composer {...chat} runtimeControl={{ ...control, onSelect: noop }} />,
  )

  try {
    await act(async () => host.querySelector<HTMLButtonElement>('[data-model-chip]')?.click())
    const press = async (selector: string, text: string) => {
      const button = [...document.querySelectorAll<HTMLElement>(selector)].find((el) =>
        el.textContent.includes(text),
      )

      assert.ok(button, text)
      await act(async () => button.click())
    }

    await press('[role=option]', 'Small')
    await press('[role=radio]', 'High')
    assert.deepEqual(writes, [])
    await press('button', 'Apply')
    assert.deepEqual(writes, ['model', 'effort'])
  } finally {
    window.api.agentSetSessionConfig = original
    await close()
  }
})

test('the suggestion request waits for an empty editor outside composition, including after a draft restore', async () => {
  claimComposerDrafts('u')
  saveComposerDraft('with-file', { text: '', filePaths: ['note.txt'], folderPaths: [] })
  let ready: string | undefined
  const composer = (key: string) => (
    <Composer
      {...chat}
      draftKey={key}
      onReplyReady={(value) => {
        ready = value
      }}
    />
  )
  const { host, close, render } = await mount(composer('no-file'))

  try {
    assert.equal(ready, 'no-file')
    const editor = host.querySelector<HTMLElement>('[role=textbox]')

    assert.ok(editor)
    const fire = async (event: string, value = '') =>
      act(async () => {
        editor.textContent = value
        editor.dispatchEvent(new Event(event, { bubbles: true }))
      })

    await fire('input', ' ')
    assert.equal(ready, undefined)
    await fire('input')
    assert.equal(ready, 'no-file')
    await fire('compositionstart')
    assert.equal(ready, undefined)
    await fire('compositionend')
    assert.equal(ready, 'no-file')
    await render(composer('with-file'))
    assert.equal(ready, undefined)
  } finally {
    await close()
    clearComposerDrafts()
  }
})

test('writing in a chat asks once for its agent to start, and says nothing of the text', async () => {
  const read = spyOn(window.api, 'agentGetSessionConfig')
  const warms = () => read.mock.calls.filter((call) => call[2])
  const open = async (sessionId: string, device: object = {}, foreign = false) => {
    const value = { ...runtime, local: { ...runtime.local, ...device } }

    claimComposerDrafts('u')
    saveComposerDraft(sessionId, { text: 'Kept draft', filePaths: [], folderPaths: [] })
    const { host, close } = await mount(
      <Composer
        {...chat}
        modelSession={foreign ? undefined : { ...session, sessionId }}
        runtimeControl={{ ...control, value, options: [value] }}
        draftKey={sessionId}
      />,
    )
    const editor = host.querySelector<HTMLElement>('[aria-label="Message"]')

    assert.ok(editor)
    const type = async (text: string) =>
      act(async () => {
        editor.textContent = text
        editor.dispatchEvent(new Event('input', { bubbles: true }))
      })

    return { host, close, editor, type }
  }

  try {
    const own = await open('typed-chat')

    assert.equal(own.editor.textContent, 'Kept draft')
    await act(async () => own.editor.focus())
    await own.type('')
    assert.equal(warms().length, 0, 'a restored draft, focus and clearing it start nothing')
    await own.type('S')
    await own.type('Secret plan')
    assert.deepEqual(warms(), [['typed-chat', 'team', true]])
    await own.close()
    for (const [name, device, foreign] of [
      ['box-chat', { box: { provider: 'instabox' } }, false],
      ['offline-chat', { online: false }, false],
      ['foreign-chat', {}, true],
    ] as const) {
      const other = await open(name, device, foreign)

      await other.type('Hello')
      await other.close()
      assert.equal(warms().length, 1, name)
    }
    const sent = await open('sent-chat')

    await act(async () =>
      sent.host.querySelector<HTMLButtonElement>('[aria-label="Send"]')?.click(),
    )
    await sent.type('And another')
    await sent.close()
    assert.equal(warms().length, 1, 'the sent message started the agent')
  } finally {
    read.mockRestore()
    clearComposerDrafts()
  }
})

test('the local draft command preserves mixed text and bypasses the ordinary chat send', async () => {
  const onSend = mock(() => true)
  const onLocalCommand = mock((text: string, files: number) =>
    text.startsWith('/acompanhar') ? text === '/acompanhar' && files === 0 : null,
  )
  const { host, close } = await mount(
    <Composer {...chat} onSend={onSend} onLocalCommand={onLocalCommand} />,
  )

  try {
    const editor = host.querySelector<HTMLElement>('[aria-label="Message"]')

    assert.ok(editor)
    const submit = async (text: string) => {
      await act(async () => {
        editor.textContent = text
        if (editor.firstChild) window.getSelection()?.collapse(editor.firstChild, text.length)
        editor.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => {
        editor.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
        )
      })
    }

    await submit('/acompanhar amanhã')
    assert.equal(editor.textContent, '/acompanhar amanhã')
    await submit('/acompanhar')
    assert.equal(editor.textContent, '')
    assert.deepEqual(onLocalCommand.mock.calls, [
      ['/acompanhar amanhã', 0],
      ['/acompanhar', 0],
    ])
    assert.equal(onSend.mock.calls.length, 0)
  } finally {
    await close()
  }
})

test('an accepted review clears a switched draft only when its model and computer still match', async () => {
  const { modelChip } = await import('../../../mexerica/mention/modelHint')
  let latest: {
    state: ReturnType<typeof useComposerState>
    actions: ReturnType<typeof useComposerActions>
  } | null = null
  let acceptance = Promise.withResolvers<boolean>()

  function ReviewComposer({ draftKey }: { draftKey: string }) {
    const state = useComposerState({
      hero: false,
      readOnly: false,
      streaming: false,
      autoFocus: false,
    })
    const actions = useComposerActions(state, {
      draftKey,
      readOnly: false,
      clearStoredDraft: noop,
      streaming: false,
      onSend: () => acceptance.promise,
    })

    latest = { state, actions }

    return <div ref={state.ref} contentEditable />
  }

  const first = 'test:review-first'
  const second = 'test:review-second'
  const reviewer = { model: 'model-b', label: 'Reviewer', runtimeId: 'computer-b' }
  const draft = { text: 'Review with @Reviewer', filePaths: [], folderPaths: [], reviewer }

  claimComposerDrafts('u')
  const { render, close } = await mount(<ReviewComposer draftKey={first} />)

  async function sendReview() {
    await act(async () => {
      latest?.state.ref.current?.replaceChildren(
        document.createTextNode('Review with '),
        modelChip({
          value: reviewer.model,
          label: reviewer.label,
          runtimeId: reviewer.runtimeId,
          required: true,
          provider: '',
        }),
      )
      latest?.actions.submit()
    })
  }

  try {
    saveComposerDraft(first, draft)
    await sendReview()
    await render(<ReviewComposer draftKey={second} />)
    await act(async () => acceptance.resolve(true))
    assert.equal(loadComposerDraft(first), null)

    acceptance = Promise.withResolvers<boolean>()
    await render(<ReviewComposer draftKey={first} />)
    await sendReview()
    await render(<ReviewComposer draftKey={second} />)
    const newer = { ...draft, reviewer: { ...reviewer, runtimeId: 'computer-a' } }

    saveComposerDraft(first, newer)
    await act(async () => acceptance.resolve(true))
    assert.deepEqual(loadComposerDraft(first), newer)
  } finally {
    await close()
    clearComposerDrafts()
  }
})
