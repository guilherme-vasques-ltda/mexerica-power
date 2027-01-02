// Every AI the app offers shows its own name, its own mark and a model wherever one is picked:
// a conversation's picker, an Agent's picker and the Connect your AI screen.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { saveConnection } from '../../../../runtime/image/mexerica/pi-connections.mjs'
import { AGENT_PROVIDERS, agentProvider } from '../../types/runtime'
import { programName } from '../ai-for-bots/model'
import { CONNECT_AI_PROVIDERS } from '../connect-ai/catalog'

import type { SessionConfigOption } from '../../api/session-config-types'
import type { AgentProvider, RuntimeInstance } from '../../types/runtime'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
Object.assign(dom, {
  api: {
    onAppShortcut: () => () => {},
    localRuntimeRefreshModels: () => Promise.reject(new Error('no local runtime in tests')),
  },
})

let connections: { id: string; card: string }[] = []

mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../connect-ai/usePiConnections', () => ({
  usePiConnections: () => ({ runtimeId: 'pi', connections }),
}))

const { createRoot } = await import('react-dom/client')
const { ModelSelector } = await import('../../components/agent/panel/ModelSelector')
const { CardGrid } = await import('../connect-ai/CardGrid')
const { ProviderLogo } = await import('../connect-ai/logos/ProviderLogo')
const { PLAN_PROGRAMS } = await import('../connect-ai/planPrograms')

const MODEL = 'openai/model-1'

/** The models as the computer's own agent lists them, one connection per name, saved for real. */
function connected(cards: readonly { id: string; name: string }[]): SessionConfigOption {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'every-ai-'))

  try {
    connections = cards.map(({ id: card, name }) => ({
      card,
      id: saveConnection(dir, {
        name,
        protocol: 'openai-chat',
        baseUrl: 'https://ai.example/v1',
        models: [MODEL],
        key: 'fictitious-key-000',
      }),
    }))
    const { providers } = JSON.parse(readFileSync(path.join(dir, 'models.json'), 'utf8')) as {
      providers: Record<string, { models: { id: string; name: string }[] }>
    }
    const options = Object.entries(providers).flatMap(([id, { models }]) =>
      models.map((model) => ({ value: `${id}/${model.id}`, name: model.name })),
    )

    return { id: 'model', name: 'Model', kind: 'model', currentValue: options[0].value, options }
  } finally {
    rmSync(dir, { recursive: true })
  }
}

const runtime = (provider: AgentProvider): RuntimeInstance => ({
  id: provider,
  provider,
  label: provider,
  status: 'active',
  kind: 'local',
  createdAt: '2026-12-01T00:00:00Z',
  local: {
    ownerUserId: 'user',
    deviceId: 'device',
    deviceLabel: 'Laptop',
    online: true,
    signedIn: true,
  },
})

async function shown(element: React.ReactElement) {
  const container = dom.document.createElement('div')

  dom.document.body.replaceChildren(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => root.render(element))

  return { body: dom.document.body, close: () => act(() => root.unmount()) }
}

type Box = { querySelector: (selector: string) => { outerHTML: string } | null }

const drawing = (box: Box) =>
  box.querySelector('svg, img')?.outerHTML.replace(/ class="[^"]*"/gu, '')

/** The plug an AI without a mark of its own falls back to. */
const plug = async () => {
  const view = await shown(<ProviderLogo id="other" />)
  const drawn = drawing(view.body)

  await view.close()

  return drawn
}

const picker = (model: SessionConfigOption, place: { inComposer: true } | { asRow: true }) => (
  <ModelSelector
    {...place}
    provider="pi"
    disabled={false}
    control={{
      data: { status: 'ready', options: [model] },
      loading: false,
      slow: false,
      saving: false,
      error: null,
      writeError: null,
      queued: undefined,
      open: true,
      setOpen: () => {},
      select: () => {},
      refresh: () => {},
      runtimeId: 'pi',
      engine: {
        onOpen: () => {},
        control: {
          value: { id: 'pi', provider: 'pi', label: 'Pi' },
          options: AGENT_PROVIDERS.map(runtime),
          onSelect: () => {},
        },
      },
    }}
  />
)

const places = [
  ['a conversation', { inComposer: true }],
  ['an Agent', { asRow: true }],
] as const

for (const [where, place] of places) {
  test(`the picker of ${where} names and marks every AI above its models`, async () => {
    const none = await plug()
    const view = await shown(picker(connected(CONNECT_AI_PROVIDERS), place))
    const groups = [...view.body.querySelectorAll('[role="group"]')]

    for (const { id, name } of CONNECT_AI_PROVIDERS) {
      const group = groups.find((item) => {
        const label = item.querySelector('.truncate')?.textContent ?? ''

        return label === name || label.startsWith(`${name} · `)
      })

      assert.ok(group, `${id}: no models under its name`)
      assert.ok(drawing(group), `${id}: no mark`)
      assert.notEqual(drawing(group), none, `${id}: no mark of its own`)
      assert.match(group.querySelector('[role="option"]')?.textContent ?? '', /model-1/, id)
    }
    await view.close()
  })

  test(`the picker of ${where} names and marks every program`, async () => {
    const view = await shown(picker(connected(CONNECT_AI_PROVIDERS), place))
    const rail = [...view.body.querySelectorAll('[role="toolbar"] button')]
    // Pi is never named: what it runs shows under the connections made with a key.
    const programs = AGENT_PROVIDERS.filter((provider) => provider !== 'pi')
    const marks = programs.map((provider) => {
      const { label } = agentProvider(provider)
      const button = rail.find((item) => item.getAttribute('aria-label') === label)

      assert.ok(button, `${provider}: not offered as ${label}`)
      assert.ok(drawing(button), `${provider}: no mark`)

      return drawing(button)
    })

    assert.equal(new Set(marks).size, programs.length, 'two programs share a mark')
    await view.close()
  })
}

test('a second connection and a renamed one keep the mark of their AI', async () => {
  const model = connected([
    { id: 'groq', name: 'Groq' },
    { id: 'groq', name: 'Groq 2' },
    { id: 'groq', name: 'Work' },
  ])
  const view = await shown(picker(model, { inComposer: true }))
  const groups = [...view.body.querySelectorAll('[role="group"]')]

  assert.deepEqual(
    groups.map((group) => group.querySelector('.truncate')?.textContent),
    ['Groq · OpenAI', 'Groq 2 · OpenAI', 'Work'],
  )
  for (const group of groups) assert.match(drawing(group) ?? '', /groq\.svg/)
  await view.close()
})

test('the Connect your AI screen names and marks every AI and every plan', async () => {
  const none = await plug()
  const view = await shown(<CardGrid saved={[]} legacy={[]} offered onPick={() => {}} />)
  const cards = [...view.body.querySelectorAll('section button, section li, section div')]

  for (const name of [
    ...CONNECT_AI_PROVIDERS.map((provider) => provider.name),
    ...PLAN_PROGRAMS.map(programName),
  ]) {
    const card = cards.find(
      (item) =>
        item.querySelector('.truncate, .font-medium')?.textContent === name && drawing(item),
    )

    assert.ok(card, `${name}: no card with its name and a mark`)
    assert.notEqual(drawing(card), none, `${name}: no mark of its own`)
  }
  await view.close()
})
