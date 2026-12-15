// The label, the notice and the suspended switch as they render, with answers a server would give.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'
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

const actual = await import('../../api')

mock.module('../../api', () => ({
  ...actual,
  api: {
    ...actual.api,
    agentGetAutoModeBypass: async () => answer,
    agentSetAutoModeBypass: async (sessionId: string, bypass: boolean) => {
      sent.push([sessionId, bypass])
      // As the server does: a switch turned off has nothing suspending it.
      answer = { enabled: true, bypass }

      return { ok: true, bypass }
    },
  },
}))
const { useBypassControl } = await import('../../components/agent/panel/sessionBypass')
const { VoiceMarkChip } = await import('./VoiceMarkChip')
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

test('the notice: neutral unless the server says typing resumes it, and nothing when nothing suspends it', async () => {
  const shown = async (next: Record<string, unknown>) => {
    answer = next

    return (await mount(<VoiceSuspendedNotice sessionId="bot" streaming={false} />)).text()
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
    'Acesso total suspenso por um pedido de voz. Quando a tarefa terminar, digite um novo pedido para retomar.',
  )
  // A reason this app does not know is not shown as this one.
  assert.equal(await shown({ bypass: false, suspended: { by: 'something else' } }), '')
})

test('the switch while suspended shows as the person set it, and turning it off really sends the change', async () => {
  let control: ReturnType<typeof useBypassControl>

  function Switch() {
    control = useBypassControl('bot')

    return <span>{control ? (control.active ? 'on' : 'off') : 'unknown'}</span>
  }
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
