import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { RuntimeExecution } from '../../lib/runtimeExecution'

const dom = new Window({ url: 'https://mexerica.local' })
let answer: () => Promise<unknown> = () => Promise.resolve({ plan: null })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

Object.assign(dom, { api: { agentGetWorkPlan: () => answer() } })
for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
}
for (const [key, value] of Object.entries(browser)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')
const { clearPendingMessageReveal, getPendingMessageReveal } =
  await import('../search/messageNavigation')
const { useWorkSection } = await import('./useWorkSection')

const roots: { unmount: () => void }[] = []
const opened: unknown[][] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount()
  })
  queryClient.clear()
  document.body.innerHTML = ''
  opened.length = 0
  clearPendingMessageReveal()
})

const steps = [
  { content: 'Ler o contrato', status: 'completed', callId: 'call-1' },
  { content: 'Conferir os valores', status: 'in_progress' },
  { content: 'Escrever o resumo', status: 'pending' },
]
const running: RuntimeExecution = {
  state: 'active',
  tools: [
    {
      id: 'call-7',
      status: 'running',
      title: 'pnpm test',
      terminal: { terminalId: 't', command: 'pnpm test', status: 'running' },
    },
  ],
}

function Host({ runtimeState, enabled }: { runtimeState?: RuntimeExecution; enabled?: boolean }) {
  const section = useWorkSection({
    sessionId: 'chat',
    teamId: 'team',
    enabled,
    runtimeState,
    onOpenRequest: (...args) => opened.push(args),
  })

  return section ? section.content : null
}

async function show(plan: unknown, runtimeState?: RuntimeExecution, enabled?: boolean) {
  answer = () => Promise.resolve({ plan })
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  roots.push(root)
  await act(async () => root.render(createElement(Host, { runtimeState, enabled })))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

  return container
}

const button = (container: HTMLElement, name: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent?.startsWith(name))!
const group = (container: HTMLElement, name: string) =>
  container.querySelector(`[role="group"][aria-label="${name}"]`)

test('a summary without a readable conversation does not fetch or show progress', async () => {
  const container = await show({ running: true, steps }, running, false)

  assert.equal(queryClient.getQueryState(queryKeys.workPlan('team', 'chat'))?.status, 'pending')
  assert.equal(queryClient.getQueryState(queryKeys.workPlan('team', 'chat'))?.fetchStatus, 'idle')
  assert.equal(container.textContent, '')
})

test('while a turn runs: done folded in one line, the step with what runs in it, then the rest', async () => {
  const container = await show({ running: true, steps, actions: 4 }, running)

  assert.match(container.textContent ?? '', /Working · 1 of 3 steps done/)
  assert.equal(button(container, 'Done (1)').getAttribute('aria-expanded'), 'false')
  assert.doesNotMatch(container.textContent ?? '', /Ler o contrato/)
  assert.match(group(container, 'Now')?.textContent ?? '', /Conferir os valores/)
  assert.match(
    group(container, 'Now')?.querySelector('[data-work-live]')?.textContent ?? '',
    /Running a command.*pnpm test/,
  )
  assert.match(group(container, 'Next')?.textContent ?? '', /Escrever o resumo/)
  await act(async () => button(container, 'Conferir os valores').click())
  assert.deepEqual(opened, [['chat', { toolCallId: 'call-7' }]])
})

test('after the turn, from the stored answer: paused, no "now", and a step opens where it happened', async () => {
  const container = await show({ running: false, steps, message: { id: 'a1', index: 4 } })

  assert.match(container.textContent ?? '', /Paused/)
  assert.equal(group(container, 'Now'), null)
  await act(async () => button(container, 'Done (1)').click())
  await act(async () => button(container, 'Ler o contrato').click())
  assert.deepEqual(opened, [['chat']])
  assert.deepEqual(getPendingMessageReveal(), {
    sessionId: 'chat',
    messageId: 'a1',
    messageIndex: 4,
    conversationKind: 'agent',
    toolCallId: 'call-1',
  })
})

test('a running turn without a list says how many steps it took, not an older list', async () => {
  const container = await show(
    { running: true, earlier: true, steps, actions: 4, message: { id: 'a1', index: 4 } },
    running,
  )

  assert.match(container.textContent ?? '', /Working · 4 steps so far/)
  assert.doesNotMatch(container.textContent ?? '', /Escrever o resumo/)
})

test('a server without the read, or a refused one, shows nothing, not even what was there', async () => {
  const container = await show({ running: false, steps, message: { id: 'a1', index: 4 } })

  assert.match(container.textContent ?? '', /Escrever o resumo/)
  answer = () => Promise.reject(new Error('404'))
  await act(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.workPlan('team', 'chat') })
  })
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.equal(container.textContent, '')
})

test('a finished step says in words who vouches for it: the app with its proof, or only the Bot', async () => {
  const container = await show({
    running: false,
    steps: [
      {
        content: 'Rodar `pnpm test`',
        status: 'completed',
        checked: { kind: 'command', callId: 'c', at: Date.now() },
      },
      { content: 'Revisar tudo', status: 'completed' },
      { content: 'Avisar o Rui', status: 'skipped' },
    ],
    message: { id: 'a1', index: 4 },
  })

  await act(async () => button(container, 'Done (2)').click())
  const [proven, said, skipped] = [...container.querySelectorAll('li button')]

  assert.match(proven.textContent ?? '', /The app checked/)
  assert.match(proven.getAttribute('title') ?? '', /saw this command finish without errors/)
  assert.match(said.textContent ?? '', /The Agent says/)
  assert.match(said.getAttribute('title') ?? '', /saw no proof/)
  assert.doesNotMatch(skipped.textContent ?? '', /checked|says/)
})
