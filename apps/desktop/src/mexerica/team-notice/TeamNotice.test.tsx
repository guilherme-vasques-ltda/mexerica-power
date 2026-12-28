import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { TeamNoticeDraft, TeamNoticeState } from '../../../shared/mexerica/team-notice'

const dom = new Window()
const kept = new Map<string, string>([['nuphos.locale', 'en']])
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
}

Object.defineProperty(dom, 'localStorage', { configurable: true, value: storage })
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  localStorage: storage,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const LATER = new Date(Date.now() + 86_400_000).toISOString()
const notice = (text: string, revision: string, until = LATER) => ({ text, revision, until })
let teams: Record<string, TeamNoticeState | Error> = {}
let refuse: string | null = null
const sent: (TeamNoticeDraft | string)[] = []

Object.assign(dom, {
  api: {
    mexericaTeamNotice: async (teamId: string) => {
      const answer = teams[teamId]!

      if (answer instanceof Error) throw answer

      return answer
    },
    mexericaPublishTeamNotice: async (teamId: string, draft: TeamNoticeDraft) => {
      sent.push(draft)
      if (refuse) throw new Error(refuse)

      const next = { maxChars: 200, notice: notice(draft.text, 'new', draft.until) }

      teams[teamId] = next

      return next
    },
    mexericaRemoveTeamNotice: async (teamId: string, seen: string) => {
      sent.push(seen)

      const next = { maxChars: 200, notice: null }

      teams[teamId] = next

      return next
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { TeamNoticeBar } = await import('./TeamNoticeBar')
const { TeamNoticeCard } = await import('./TeamNoticeCard')

const settle = async () => {
  for (let index = 0; index < 6; index++) await act(() => Bun.sleep(5))
}

async function show(ui: React.ReactNode, run: (node: HTMLElement) => Promise<void> | void) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  dom.document.body.append(node as never)
  try {
    await act(() => root.render(ui))
    await settle()
    await run(node)
  } finally {
    await act(() => root.unmount())
    node.remove()
  }
}

const button = (node: HTMLElement, name: string) =>
  [...node.querySelectorAll('button')].find(
    (one) => (one.getAttribute('aria-label') ?? one.textContent) === name,
  )
const press = async (node: HTMLElement, name: string) => {
  await act(() => button(node, name)!.click())
  await settle()
}
const team = (role: string, id = 'a') => ({ id, name: 'Team', role }) as never

beforeEach(() => {
  queryClient.clear()
  kept.clear()
  sent.length = 0
  refuse = null
  teams = { a: { maxChars: 200, notice: notice('No <b>work</b> on Friday', 'one') } }
})

test('shows the notice as text, and closing lasts until another one', async () => {
  await show(<TeamNoticeBar teamId="a" />, async (node) => {
    assert.equal(node.querySelector('[role="status"] p')?.textContent, 'No <b>work</b> on Friday')
    assert.equal(node.querySelector('b'), null)
    await press(node, 'Dismiss')
    assert.equal(node.querySelector('p'), null)
  })
  await show(<TeamNoticeBar teamId="a" />, (node) => {
    assert.equal(node.querySelector('p'), null)
  })
  teams.a = { maxChars: 200, notice: notice('Back on Monday', 'two') }
  queryClient.clear()
  await show(<TeamNoticeBar teamId="a" />, (node) => {
    assert.equal(node.querySelector('p')?.textContent, 'Back on Monday')
  })
})

test('an older server, an expired notice and another team show nothing of it', async () => {
  teams = {
    old: new Error('not found'),
    past: { maxChars: 200, notice: notice('Old', 'x', new Date(Date.now() - 1000).toISOString()) },
    b: { maxChars: 200, notice: null },
  }
  for (const id of Object.keys(teams))
    await show(<TeamNoticeBar teamId={id} />, (node) => {
      assert.equal(node.querySelector('p'), null)
    })
  await show(<TeamNoticeCard team={team('ADMINISTRATOR', 'old')} />, (node) => {
    assert.equal(node.textContent, '')
  })
})

test('an administrator publishes over what they saw, and removes it', async () => {
  await show(<TeamNoticeCard team={team('ADMINISTRATOR')} />, async (node) => {
    await press(node, 'Publish')
    const draft = sent[0] as TeamNoticeDraft

    assert.equal(draft.seen, 'one')
    assert.equal(draft.text, 'No <b>work</b> on Friday')
    assert.equal(draft.until, LATER)
    await press(node, 'Remove notice')
    assert.equal(dom.document.activeElement?.tagName, 'TEXTAREA')
    assert.equal(sent[1], 'new')
    assert.equal(button(node, 'Remove notice'), undefined)
    assert.equal((button(node, 'Publish') as HTMLButtonElement).disabled, true)
  })
})

test('a first notice stays seven days', async () => {
  teams.a = { maxChars: 200, notice: null }
  await show(<TeamNoticeCard team={team('ADMINISTRATOR')} />, async (node) => {
    const field = node.querySelector('textarea')!

    await act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        field,
        'Oi',
      )
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
    })
    await press(node, 'Publish')
    const until = Date.parse((sent[0] as TeamNoticeDraft).until)

    assert.ok(until > Date.now() + 6 * 86_400_000 && until < Date.now() + 9 * 86_400_000)
  })
})

test('dismissing with the keyboard moves on to the next control', async () => {
  const ui = (
    <>
      <TeamNoticeBar teamId="a" />
      <button type="button">Next</button>
    </>
  )

  await show(ui, async (node) => {
    button(node, 'Dismiss')!.focus()
    await press(node, 'Dismiss')
    assert.equal(dom.document.activeElement?.textContent, 'Next')
  })
})

test('a refusal keeps the text on screen', async () => {
  refuse = 'offline'
  await show(<TeamNoticeCard team={team('ADMINISTRATOR')} />, async (node) => {
    await press(node, 'Publish')
    assert.equal(node.querySelector('textarea')?.value, 'No <b>work</b> on Friday')
    assert.ok(button(node, 'Remove notice'))
  })
})

test('the others read it in Settings and cannot change it', async () => {
  for (const role of ['EDITOR', 'VIEWER'])
    await show(<TeamNoticeCard team={team(role)} />, (node) => {
      assert.match(node.textContent ?? '', /No <b>work<\/b> on Friday/)
      assert.equal(node.querySelector('textarea, button'), null)
    })
})
