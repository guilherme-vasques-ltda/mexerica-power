import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { parseTrialItem, parseTrialOffer } from '../../../shared/mexerica/skill-trial.ts'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: { getItem: () => null, setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const prompts = ['Sum it up', 'Who does what?', 'Write the e-mail']
const calls: unknown[][] = []
let offered = true
let item: Record<string, unknown> | undefined
const trial = (patch: object = {}) => ({
  id: 't1',
  ai: 'Claude Code',
  status: 'marking',
  done: 6,
  total: 6,
  cases: prompts.map((prompt) => ({ prompt, answers: { a: 'one', b: 'two' }, right: {} })),
  spent: [],
  createdAt: '2027-01-02T12:00:00.000Z',
  ...patch,
})
const marks = { a: true, b: false }
const finished = (patch: object = {}) =>
  trial({
    status: 'finished',
    cases: prompts.map((prompt) => ({
      prompt,
      answers: { a: 'one', b: 'two' },
      right: marks,
      withSide: 'a',
    })),
    score: { with: 3, without: 0 },
    ...patch,
  })

Object.assign(dom, {
  api: {
    mexericaSkillTrialOffered: async () => offered,
    mexericaSkillTrialOffer: async () =>
      parseTrialOffer({
        ais: [{ runtimeId: 'r1', label: 'Claude Code', provider: 'claude-code' }],
        otherFiles: 1,
        item,
        changed: false,
      }),
    mexericaSkillTrial: async () => parseTrialItem({ item }),
    mexericaSkillTrialStart: async (...args: unknown[]) => {
      calls.push(args)
      item = trial()

      return parseTrialItem({ item })
    },
    mexericaSkillTrialMark: async (...args: unknown[]) => {
      calls.push(args)

      return parseTrialItem({ item })
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { SkillTrialSection } = await import('./SkillTrialSection')
const { useDetailSidebarTransition } = await import('../../hooks/useDetailSidebarTransition')
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))

const section = <SkillTrialSection teamId="team" scope="team" name="notes" />

async function show(current?: Record<string, unknown>, shown = section) {
  item = current
  calls.length = 0
  const node = document.createElement('div')

  document.body.append(node)
  const root = createRoot(node)

  await act(() =>
    root.render(<QueryClientProvider client={new QueryClient()}>{shown}</QueryClientProvider>),
  )
  await settle()
  const button = (label: string) =>
    [...document.querySelectorAll('button')].findLast((one) => one.textContent.trim() === label)

  return {
    node,
    button,
    text: () => document.body.textContent,
    press: async (label: string) => {
      const one = button(label)

      assert.ok(one, label)
      await act(() => one.click())
      await settle()
    },
    close: async () => {
      await act(() => root.unmount())
      node.remove()
    },
  }
}

function Pane({ onClose }: { onClose: () => void }) {
  const { panelRef } = useDetailSidebarTransition(onClose)

  return (
    <aside
      ref={(node) => {
        panelRef.current = node
      }}
    >
      {section}
    </aside>
  )
}

test('Escape closes the dialog and leaves the skill open; the next one closes the skill', async () => {
  let closed = 0
  const onClose = () => {
    closed += 1
  }
  const { node, press, close } = await show(undefined, <Pane onClose={onClose} />)
  const escape = async () => {
    await act(() =>
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })),
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)))
  }

  await press('Test the skill')
  await escape()
  assert.equal(document.querySelector('[role="dialog"]'), null)
  assert.ok(node.textContent.includes('Test the skill'))
  assert.equal(closed, 0)
  await escape()
  assert.equal(closed, 1)
  await close()
})

test('an old server shows nothing', async () => {
  offered = false
  const page = await show()

  assert.equal(page.node.textContent, '')
  await page.close()
  offered = true
})

test('nothing is sent before the button, which waits for the three requests', async () => {
  const page = await show()

  await page.press('Test the skill')
  assert.ok(page.text().includes('Nothing was sent yet.'))
  assert.ok(page.text().includes('6 answers from your account'))
  assert.ok(page.text().includes('The test does not use its programs'))
  assert.equal(page.button('Test')?.disabled, true)
  await page.press('Not now')
  assert.deepEqual(calls, [])
  await page.close()
})

test('the requests of the last test come back, and the start carries them', async () => {
  const page = await show(finished())

  await page.press('Test again')
  await page.press('Test')
  const [[team, scope, start]] = calls as [[string, string, Record<string, unknown>]]

  assert.deepEqual([team, scope], ['team', 'team'])
  assert.equal(start.name, 'notes')
  assert.equal(start.runtimeId, 'r1')
  assert.deepEqual(start.requests, prompts)
  await page.close()
})

test('while marking nothing says which answer had the skill', async () => {
  const page = await show(trial())

  await page.press('Open')
  assert.ok(page.text().includes('Answer A'))
  assert.ok(!page.text().includes('With the skill'))
  await page.press('Right')
  assert.deepEqual(calls[0]?.[2], { name: 'notes', id: 't1', index: 0, side: 'b', right: true })
  await page.close()
  assert.ok(
    !('withSide' in parseTrialItem({ item: { ...finished(), status: 'marking' } }).cases[0]!),
  )
})

test('the result says how much was used, that it is not known, or that it waits', async () => {
  const spent = [{ id: '5h', label: '5-hour', from: 12, to: 14 }]
  const known = await show(finished({ spent }))

  assert.ok(known.text().includes('With the skill: 3 of 3 right'))
  assert.ok(known.text().includes('Without it: 0 of 3'))
  assert.ok(known.text().includes('It helps'))
  assert.ok(known.text().includes('from 12% to 14% of the limit'))
  assert.ok(known.text().includes('the use of the whole account'))
  await known.close()
  const unknown = await show(finished())

  assert.ok(unknown.text().includes('not possible to measure how much this test used.'))
  assert.ok(!unknown.text().includes('%'))
  await unknown.close()
  const waiting = await show(finished({ spent: undefined }))

  assert.ok(waiting.text().includes('Waiting for Claude Code'))
  await waiting.close()
})

test('a test that got in the way or changed nothing is told as it is', async () => {
  const worse = await show(finished({ score: { with: 1, without: 2 } }))

  assert.ok(worse.text().includes('It got in the way'))
  await worse.close()
  const same = await show(finished({ score: { with: 2, without: 2 } }))

  assert.ok(same.text().includes('It made no difference'))
  await same.close()
})
