// The label, the notice and the suspended switch as they render, with answers a server would give.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Node: dom.Node,
  CustomEvent: dom.CustomEvent,
  localStorage: { getItem: () => 'pt-BR' },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

/** What the server answers for the switch, and what the app sent to change it. */
let answer: Record<string, unknown> = { enabled: true, bypass: true }
const sent: [string, boolean][] = []
let saveFails = false

const actual = await import('../../api')

mock.module('../../api', () => ({
  ...actual,
  api: {
    ...actual.api,
    agentGetAutoModeBypass: async () => answer,
    agentSetAutoModeBypass: async (sessionId: string, bypass: boolean) => {
      sent.push([sessionId, bypass])
      if (saveFails) throw new Error('not saved')
      // As the server does: a switch turned off has nothing suspending it.
      answer = { enabled: true, bypass }

      return { ok: true, bypass }
    },
  },
}))
const { useBypassControl } = await import('../../components/agent/panel/sessionBypass')
const { normalizeTurnInterruptedPart } =
  await import('../../components/agent/panel/turnInterrupted')
const { TurnInterruptedPartView } =
  await import('../../components/agent/panel/TurnInterruptedPartView')
const { VoiceMarkChip } = await import('./VoiceMarkChip')
const { suspendedControl } = await import('./suspended-control')
const { useVoiceSuspension } = await import('./useVoiceSuspension')
const { VoiceSuspendedNotice } = await import('./VoiceSuspendedNotice')

async function mount(node: React.ReactNode) {
  const host = dom.document.createElement('div')

  dom.document.body.appendChild(host)
  const root = createRoot(host as never)

  await act(async () => {
    root.render(node)
  })
  // The read of the switch is a promise: let it land.
  await act(async () => {
    await Promise.resolve()
  })

  return { text: () => host.textContent ?? '', host, root }
}

const typed = {
  version: 1,
  sender: { type: 'user', id: 'owner', displayName: 'Owner' },
  source: 'nuphos',
  sentAt: '2026-01-01T00:00:00.000Z',
}

test('the label: said by the person, handed on by another conversation, and nothing for any other message', async () => {
  const said = await mount(
    <VoiceMarkChip metadata={{ ...typed, voice: { provider: 'google', proven: false } }} />,
  )
  const handed = await mount(
    <VoiceMarkChip metadata={{ ...typed, voice: { provider: 'delegated', proven: false } }} />,
  )
  const plain = await mount(<VoiceMarkChip metadata={typed} />)
  const broken = await mount(<VoiceMarkChip metadata={{ ...typed, voice: { proven: true } }} />)

  assert.equal(said.text(), 'Enviado por voz')
  assert.equal(handed.text(), 'Origem: ligação')
  assert.equal(plain.host.innerHTML, '')
  assert.equal(broken.host.innerHTML, '')
  // No provider is ever shown.
  assert.ok(!said.host.innerHTML.includes('google'))
})

/** Renders what a hook gives, and hands it to the test once it is on screen. */
function Probe<T>({
  use,
  seen,
  show,
}: {
  use: () => T
  seen: (value: T) => void
  show: (value: T) => React.ReactNode
}) {
  const value = use()

  useEffect(() => seen(value))

  return <>{show(value)}</>
}

/** What the panel keeps for the conversation: the mode in effect, off while suspended. */
const picked: boolean[] = []
const panel = { active: false, onSelect: (bypass: boolean) => picked.push(bypass) }
const useComposerControl = () => suspendedControl(panel, 'bot', useVoiceSuspension('bot', false))
const useBotControl = () => useBypassControl('bot')

/** The notice as the panel shows it: what the server says of this conversation's switch. */
function Notice() {
  return <VoiceSuspendedNotice suspension={useVoiceSuspension('bot', false)} />
}

test('the notice: neutral unless the server says typing resumes it, and nothing when nothing suspends it', async () => {
  const shown = async (next: Record<string, unknown>) => {
    answer = next

    return (await mount(<Notice />)).text()
  }

  // An older server, a switch in effect, a switch that is off.
  assert.equal(await shown({ enabled: true, bypass: true }), '')
  assert.equal(await shown({ enabled: true, bypass: false }), '')
  // Suspended, with no way to resume said (a mark above, a Berga step, a reader who is not the owner).
  assert.equal(
    await shown({ bypass: false, suspended: { by: 'voice', waiting: false } }),
    'Acesso total suspenso por um pedido de voz.',
  )
  assert.equal(
    await shown({ bypass: false, suspended: { by: 'voice', waiting: true } }),
    'Acesso total suspenso por um pedido de voz.',
  )
  assert.equal(
    await shown({ bypass: false, suspended: { by: 'voice', waiting: false, resume: 'type' } }),
    'Acesso total suspenso por um pedido de voz. Digite um novo pedido para retomar.',
  )
  assert.equal(
    await shown({ bypass: false, suspended: { by: 'voice', waiting: true, resume: 'type' } }),
    'Acesso total suspenso por um pedido de voz. Quando o trabalho terminar, digite um novo pedido para retomar.',
  )
  // A reason this app does not know is not shown as this one.
  assert.equal(await shown({ bypass: false, suspended: { by: 'something else' } }), '')
})

test('the panel’s control while suspended: shown on, turning it off really sends the change, and the mode in effect is not touched', async () => {
  picked.length = 0
  let control: ReturnType<typeof suspendedControl>
  const Composer = () => (
    <Probe
      use={useComposerControl}
      seen={(value) => {
        control = value
      }}
      show={(value) => (value?.active ? 'on' : 'off')}
    />
  )

  answer = { enabled: true, bypass: false, suspended: { by: 'voice', waiting: true } }
  sent.length = 0
  const view = await mount(<Composer />)

  assert.equal(view.text(), 'on')
  assert.equal(panel.active, false)
  // Choosing Full Access again changes nothing, and sends nothing.
  await act(async () => {
    control!.onSelect(true)
  })
  assert.deepEqual(sent, [])
  await act(async () => {
    control!.onSelect(false)
  })
  await act(async () => {
    await Promise.resolve()
  })
  assert.deepEqual(sent, [['bot', false]])
  // The server now says the switch is off: the panel's own control is back, as it was.
  assert.equal(view.text(), 'off')
  assert.equal(control, panel)
  assert.deepEqual(picked, [])
  // With nothing suspended, or no control at all, nothing is put in its place.
  assert.equal(suspendedControl(panel, 'bot', undefined), panel)
  assert.equal(suspendedControl(undefined, 'bot', { waiting: false, typing: false }), undefined)
})

test('a Bot’s own page: the switch while suspended shows as the person set it, and can be turned off', async () => {
  let control: ReturnType<typeof useBypassControl>
  const Switch = () => (
    <Probe
      use={useBotControl}
      seen={(value) => {
        control = value
      }}
      show={(value) => (value ? (value.active ? 'on' : 'off') : 'unknown')}
    />
  )

  answer = { enabled: true, bypass: false, suspended: { by: 'voice', waiting: false } }
  sent.length = 0
  const view = await mount(<Switch />)

  // Not in effect on the server, and still the person's switch is on.
  assert.equal(view.text(), 'on')
  await act(async () => {
    control!.onSelect(false)
  })
  assert.deepEqual(sent, [['bot', false]])
  assert.equal(view.text(), 'off')
  // A switch that is simply off, with nothing suspending it, shows as off as it always did.
  answer = { enabled: true, bypass: false }
  assert.equal((await mount(<Switch />)).text(), 'off')
})

test('a reader with no control of the mode is still told that it is suspended, and promised nothing', async () => {
  // As the server answers someone who is not the owner: no way to resume.
  answer = { enabled: true, bypass: false, suspended: { by: 'voice', waiting: false } }
  const notice = await mount(<Notice />)

  assert.equal(notice.text(), 'Acesso total suspenso por um pedido de voz.')
  assert.equal(notice.host.querySelectorAll('button').length, 0)
  // A Bot's own page keeps the reason beside the mode it shows.
  let control: ReturnType<typeof useBypassControl>
  const Page = () => (
    <Probe
      use={useBotControl}
      seen={(value) => {
        control = value
      }}
      show={(value) => <VoiceSuspendedNotice suspension={value?.suspension} />}
    />
  )
  const page = await mount(<Page />)

  assert.equal(page.text(), 'Acesso total suspenso por um pedido de voz.')
  assert.deepEqual(control!.suspension, { waiting: false, typing: false })
})

test('a voice request that did not run is told by the code the server names, before any wording', async () => {
  const part = (extra: Record<string, unknown>) =>
    normalizeTurnInterruptedPart({
      type: 'turn-interrupted',
      id: 'p1',
      reason: 'cancelled',
      message: 'This request was not run. Type it in the app.',
      createdAt: '2026-01-01T00:00:00.000Z',
      ...extra,
    })!
  const shown = async (extra: Record<string, unknown>) => {
    const view = await mount(<TurnInterruptedPartView part={part(extra)} />)

    return { text: view.text(), buttons: view.host.querySelectorAll('button').length }
  }
  const told = 'Este pedido de voz não foi executado. Digite o pedido no app.'

  // The code, whatever the server's line says by then.
  const coded = await shown({ code: 'voice_engine_closed', message: 'A line worded another way.' })

  assert.ok(coded.text.includes(told))
  assert.ok(!coded.text.includes('worded another way'))
  // Nothing to press: a retry would send what was said as if it had been typed.
  assert.equal(coded.buttons, 0)
  // An older server, with its line and no code: the same text, by the line.
  assert.ok((await shown({})).text.includes(told))
  // A code this app does not know says nothing here: the turn reads as it always did.
  const unknown = await shown({ code: 'something_newer', message: 'A line worded another way.' })

  assert.ok(!unknown.text.includes(told))
  assert.equal(part({ code: 7 }).code, undefined)
})

test('a Bot’s own page: when turning it off is not saved, the switch and what suspends it are both back', async () => {
  let control: ReturnType<typeof useBypassControl>
  const Page = () => (
    <Probe
      use={useBotControl}
      seen={(value) => {
        control = value
      }}
      show={(value) => (
        <>
          {value?.active ? 'on' : 'off'}
          <VoiceSuspendedNotice suspension={value?.suspension} />
        </>
      )}
    />
  )

  answer = {
    enabled: true,
    bypass: false,
    suspended: { by: 'voice', waiting: false, resume: 'type' },
  }
  sent.length = 0
  saveFails = true
  const view = await mount(<Page />)
  const suspended =
    'onAcesso total suspenso por um pedido de voz. Digite um novo pedido para retomar.'

  assert.equal(view.text(), suspended)
  try {
    await act(async () => {
      control!.onSelect(false)
    })
    await act(async () => {
      await Promise.resolve()
    })
  } finally {
    saveFails = false
  }
  assert.deepEqual(sent, [['bot', false]])
  // Not saved: the server still holds it on and suspended, and the page says so again.
  assert.equal(view.text(), suspended)
  assert.deepEqual(control!.suspension, { waiting: false, typing: true })
})
