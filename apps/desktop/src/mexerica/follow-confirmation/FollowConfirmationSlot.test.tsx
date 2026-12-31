import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ProjectOperation, ProjectResponse } from '../projects/contract'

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
dom.localStorage.setItem('nuphos.locale', 'pt-BR')
notifyManager.setScheduler(queueMicrotask)

const wait = {
  runId: 'a'.repeat(24),
  projectId: '00000000-0000-4000-8000-000000000001',
  stageTitle: 'Assinatura',
  workflowName: 'Pedido fictício',
  source: 'Portal de assinatura',
  instruction: 'Assine o pedido',
  link: 'https://sign.example.com/envelope/482',
  reference: '482',
  deadline: '2026-12-31T20:00:00.000Z',
  status: 'waiting',
  nextStage: null,
}
let answer: ProjectResponse
const asked: ProjectOperation[] = []

Object.assign(dom, {
  api: {
    mexericaProjects: async (_team: string, op: ProjectOperation) => {
      asked.push(op)

      return answer
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { FollowConfirmationSlot } = await import('./FollowConfirmationSlot')

let root: ReturnType<typeof createRoot> | undefined

async function show(value: ProjectResponse) {
  answer = value
  const container = dom.document.createElement('div') as unknown as HTMLElement

  dom.document.body.append(container as never)
  root = createRoot(container)
  await act(async () =>
    root!.render(
      createElement(FollowConfirmationSlot, {
        teamId: 'team-a',
        sessionId: 'chat-1',
        streaming: false,
      }),
    ),
  )
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))

  return container
}
const answered = (...waits: unknown[]) =>
  ({ ok: true, value: { waits, upcoming: false } }) as ProjectResponse

afterEach(async () => {
  await act(async () => root?.unmount())
  queryClient.clear()
  asked.length = 0
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'pt-BR')
})

test('a waiting confirmation shows what to do, where it came from and the link’s domain', async () => {
  const shown = await show(answered(wait))
  const text = shown.textContent ?? ''

  for (const part of [
    'Assinatura',
    'Pedido fictício',
    'Portal de assinatura',
    'Assine o pedido',
    '482',
    'sign.example.com',
    'Aguardando confirmação',
  ])
    assert.ok(text.includes(part), part)
  const link = shown.querySelector('a')

  assert.equal(link?.getAttribute('href'), wait.link)
  assert.equal(link?.getAttribute('target'), '_blank')
  assert.deepEqual(asked, [{ kind: 'confirmationWaits', sessionId: 'chat-1' }])
  await act(async () => link!.dispatchEvent(new dom.MouseEvent('click') as never))
  // Opening it asks the server nothing.
  assert.equal(asked.length, 1)
})

test('without a link the card still tells what is awaited, and never offers to confirm', async () => {
  const shown = await show(answered({ ...wait, link: null, instruction: null }))

  assert.ok(shown.textContent?.includes('Assinatura'))
  assert.equal(shown.querySelector('a'), null)
  assert.deepEqual(
    [...shown.querySelectorAll('button:not([aria-expanded])')].map((button) => button.textContent),
    ['Abrir fluxos de trabalho'],
  )
})

test('a used confirmation names the next step only when the server does, and drops the link', async () => {
  const used = { ...wait, status: 'used', deadline: null }
  const before = await show(answered(used))

  assert.equal(before.querySelector('a'), null)
  assert.ok(!before.textContent?.includes('Arquivar'))
  await act(async () => root?.unmount())
  queryClient.clear()
  const after = await show(answered({ ...used, nextStage: 'Arquivar' }))

  assert.ok(after.textContent?.includes('Arquivar'))
})

test('several waits show the first and keep the others behind one control', async () => {
  const shown = await show(
    answered(wait, { ...wait, runId: 'b'.repeat(24), stageTitle: 'Segunda' }),
  )

  assert.ok(!shown.textContent?.includes('Segunda'))
  assert.equal(shown.querySelectorAll('a').length, 1)
})

const toggle = (scope: ParentNode) => scope.querySelector<HTMLElement>('[aria-expanded]')!
const press = (target: HTMLElement) => act(async () => target.click())
const reread = async (value: ProjectResponse) => {
  answer = value
  await act(async () => {
    await queryClient.refetchQueries()
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

test('collapsed it keeps the step, state, deadline and link, remembered for that run', async () => {
  const shown = await show(answered(wait))

  assert.equal(toggle(shown).getAttribute('aria-expanded'), 'true')
  await press(toggle(shown))
  const text = shown.textContent ?? ''

  assert.equal(toggle(shown).getAttribute('aria-expanded'), 'false')
  for (const part of ['Assinatura', 'Aguardando confirmação', 'Prazo', 'sign.example.com'])
    assert.ok(text.includes(part), part)
  assert.ok(!text.includes('Assine o pedido'))
  assert.ok(!text.includes('Portal de assinatura'))
  await act(async () => root?.unmount())
  queryClient.clear()
  assert.equal(toggle(await show(answered(wait))).getAttribute('aria-expanded'), 'false')
})

test.each(['expired', 'needs_review'])(
  'turning %s opens a collapsed card again',
  async (status) => {
    const shown = await show(answered({ ...wait, runId: 'c'.repeat(24) }))

    await press(toggle(shown))
    await reread(answered({ ...wait, runId: 'c'.repeat(24), status }))
    assert.equal(toggle(shown).getAttribute('aria-expanded'), 'true')
    // Closed again by hand it stays closed, and the next time it lapses it opens once more.
    await press(toggle(shown))
    assert.equal(toggle(shown).getAttribute('aria-expanded'), 'false')
    await reread(answered({ ...wait, runId: 'c'.repeat(24) }))
    await reread(answered({ ...wait, runId: 'c'.repeat(24), status }))
    assert.equal(toggle(shown).getAttribute('aria-expanded'), 'true')
  },
)

test.each([
  ['an older server', { ok: false, status: 404, message: 'Not found' }],
  ['a shape this app does not know', { ok: true, value: { runs: [] } }],
  ['a link that is not https', answered({ ...wait, link: ['javascript', 'alert(1)'].join(':') })],
] as [string, ProjectResponse][])('%s shows no card and no link', async (_name, value) => {
  const shown = await show(value)

  assert.equal(shown.querySelector('a'), null)
  if (_name !== 'a link that is not https') assert.equal(shown.textContent, '')
})
