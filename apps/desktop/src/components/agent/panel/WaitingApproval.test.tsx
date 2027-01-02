// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { isMac } from '../../../lib/platform'

import { DecisionCardsProvider } from './DecisionCardsProvider'
import { AuthorizationApprovalActions } from './AuthorizationActions'
import { CardConversationContext } from './connectCardContext'
import { OpenQuestionCards } from './OpenQuestionCards'
import { AuthorizationActionContext } from './parts'

import type { ToolApprovalDetails } from '../../../api/agent-chat-types'
import type { AgentApprovalCard } from '../../../api/agent-input-request'
import type { Tab } from './model'
import type { Root } from 'react-dom/client'

const conversation = { teamId: 'team', sessionId: 'chat' }
const KEY = {
  summary: { tool: 'mac_press_key', pid: 321, key: 'enter' },
  call: { title: 'local_cua', input: { tool: 'mac_press_key', arguments: { pid: 321 } } },
}
const waiting = (id: string, more: Partial<AgentApprovalCard> = {}): AgentApprovalCard => ({
  waitId: id,
  toolCallId: id,
  toolName: 'local_cua',
  askedAt: new Date(1).toISOString(),
  status: 'waiting',
  canAnswer: true,
  chatClosable: true,
  ...more,
})

let dom: Window
let root: Root
let box: HTMLElement
let reads: string[]
let sent: unknown[][]
let read: (id: string) => Promise<ToolApprovalDetails>
let restore: () => void
let ahead: number

beforeEach(async () => {
  ahead = 0
  const clock = performance.now.bind(performance)

  spyOn(performance, 'now').mockImplementation(() => clock() + ahead)
  dom = new Window()
  reads = []
  sent = []
  read = () => Promise.resolve(KEY)
  Object.assign(dom, {
    api: {
      agentNativeCuaSummary: (_session: string, id: string) => {
        reads.push(id)

        return read(id)
      },
      agentDecideToolApproval: (...args: unknown[]) => {
        sent.push(args)

        return Promise.resolve({ ok: true })
      },
    },
  })
  const globals = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const before = Object.keys(globals).map(
    (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )

  for (const [key, value] of Object.entries(globals))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  restore = () => {
    for (const [key, descriptor] of before)
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
  }
  const { createRoot } = await import('react-dom/client')

  box = dom.document.createElement('div') as unknown as HTMLElement
  dom.document.body.append(box as never)
  root = createRoot(box)
})

afterEach(async () => {
  await act(() => root.unmount())
  mock.restore()
  restore()
})

type Shown = { cards: AgentApprovalCard[]; tab?: Partial<Tab>; live?: string | null }

const answers: string[] = []
const settle = () => {
  ahead += 1_000
}

/** The chat's cards, and above them the live card `live`, as the transcript draws it. */
async function draw({ cards, tab = {}, live }: Shown) {
  const state = {
    sessionId: conversation.sessionId,
    messages: live
      ? [{ parts: [{ type: 'tool', toolCallId: live, state: 'approval-requested' }] }]
      : [],
    approvalCards: cards,
    readOnly: false,
    ...tab,
  } as unknown as Tab

  await act(() =>
    root.render(
      <CardConversationContext.Provider value={conversation}>
        <AuthorizationActionContext.Provider
          value={{
            activeToolCallId: live ?? null,
            readOnly: false,
            decide: (id) => answers.push(id),
          }}
        >
          <DecisionCardsProvider tab={state}>
            {live !== undefined && (
              <section>
                <AuthorizationApprovalActions toolCallId="live" />
              </section>
            )}
            <OpenQuestionCards tab={state} now={0} onWaitingCardDrawn={() => undefined} />
          </DecisionCardsProvider>
        </AuthorizationActionContext.Provider>
      </CardConversationContext.Provider>,
    ),
  )
  await act(() => Bun.sleep(5))
}
/** Drawn, and on screen long enough for a press to be meant for it. */
async function show(cards: AgentApprovalCard[], tab?: Partial<Tab>) {
  await draw({ cards, tab })
  settle()
}
const buttons = () => [...box.querySelectorAll<HTMLButtonElement>('[data-decision-card] button')]
const approve = () => buttons().find((button) => button.textContent?.startsWith('Approve'))
const deny = () => buttons().find((button) => button.textContent === 'Deny')
const sentTo = () => sent.map((args) => args[1])

/** A click at the place of `button`; `nth` counts the clicks of a double one, as browsers do. */
const click = (button?: HTMLButtonElement, nth = 1) =>
  act(async () => {
    button?.dispatchEvent(
      new dom.MouseEvent('click', { bubbles: true, cancelable: true, detail: nth }) as never,
    )
  })

/** A key as Chromium handles it: Enter alone also clicks the focused button, on every repeat. */
const enter = ({ repeat = false, mod = false } = {}) =>
  act(async () => {
    const focused = dom.document.activeElement as unknown as HTMLElement
    const key = new dom.KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
      repeat,
      metaKey: mod && isMac,
      ctrlKey: mod && !isMac,
    })

    focused.dispatchEvent(key as never)
    if (!key.defaultPrevented && !mod && focused.tagName === 'BUTTON')
      focused.dispatchEvent(
        new dom.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }) as never,
      )
  })

const w1 = waiting('w1')
const w2 = waiting('w2')
const over = waiting('w1', { status: 'finished' })

test('a card asked before the app opened is answered in its chat, once its details are read', async () => {
  const later = Promise.withResolvers<ToolApprovalDetails>()

  read = () => later.promise
  await show([w1])
  assert.equal(box.textContent, '')
  await act(async () => later.resolve(KEY))
  assert.match(box.textContent ?? '', /Press a key/)
  assert.match(box.textContent ?? '', /321/)
  assert.deepEqual(reads, ['w1'])
  settle()
  await click(approve())
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0]?.slice(0, 4), ['chat', 'w1', 'team', 'allow'])
  assert.equal((sent[0]?.[4] as { waitId: string }).waitId, 'w1')
  // The next read may still list it as waiting.
  await show([w1])
  assert.equal(buttons().length, 0)
})

test('an access question says its line, and a no is sent as a no', async () => {
  read = () => Promise.resolve({ call: { title: 'Can I see the screen of Mac? (Browser)' } })
  await show([w1])
  assert.match(box.textContent ?? '', /see the screen of Mac/)
  assert.equal(approve()?.disabled, false)
  await click(deny())
  assert.equal(sent[0]?.[3], 'reject')
})

test('only the person the card waits for sees it, and never beside the live card', async () => {
  const part = { type: 'tool', toolCallId: 'w1', toolName: 'local_cua', state: 'input-available' }
  const holding = (more: object, tab: Partial<Tab> = {}) =>
    ({
      messages: [{ id: 'm', role: 'assistant', parts: [{ ...part, ...more }] }],
      ...tab,
    }) as unknown as Partial<Tab>
  const asked = holding({ state: 'approval-requested', approval: { id: 'w1' } })

  await show([waiting('w1', { canAnswer: false })])
  await show([w1], { readOnly: true })
  await show([w1], asked)
  // The live card answers first; another that waits comes after it.
  await show([w1, w2], asked)
  // Answered there a moment ago, and the last read is older.
  await show([w1], holding({ state: 'output-available', approval: { id: 'w1' } }))
  // The stream is about to say it: not even a flash.
  await show([w1], { streaming: true, connected: false })
  await act(() => Bun.sleep(1_050))
  await show([w1], { streaming: true, connected: true })
  assert.doesNotMatch(box.textContent ?? '', /Approve once/)
  assert.deepEqual(reads, [])
  // The line came and the stream closed before its buttons did.
  await show([w1], holding({ state: 'output-error' }))
  assert.ok(approve())
})

test('a card no stream brings shows while another reply runs', async () => {
  await show([w2], { streaming: true, connected: true })
  assert.equal(approve(), undefined)
  await act(() => Bun.sleep(1_050))
  assert.ok(approve())
})

test('a denied tool does not reopen its stale waiting card', async () => {
  const tab: Partial<Tab> = {
    messages: [
      {
        id: 'm',
        role: 'assistant',
        parts: [
          {
            type: 'tool',
            toolCallId: 'w1',
            toolName: 'bash',
            state: 'output-error',
            errorText: 'Permission denied',
          },
        ],
      },
    ],
  }

  await show([w1], tab)
  assert.deepEqual(reads, [])
  assert.equal(approve(), undefined)

  await show([w1, w2], tab)
  assert.deepEqual(reads, ['w2'])
  assert.ok(approve())
})

test('the buttons leave when it was answered elsewhere or its time ran out', async () => {
  await show([w1])
  assert.ok(approve())
  await show([over])
  assert.equal(box.textContent, '')
  await show([w1])
  await show([waiting('w1', { status: 'timed_out' })])
  assert.match(box.textContent ?? '', /1 request expired. Nothing was done./)
  assert.equal(approve(), undefined)
})

test('without what it asks there is nothing to approve, and only the next read asks again', async () => {
  read = () => Promise.reject(new Error('offline'))
  await show([w1])
  await act(() => Bun.sleep(20))
  assert.deepEqual(reads, ['w1'])
  assert.equal(box.textContent, '')
  read = () => Promise.resolve(KEY)
  await show([waiting('w1')])
  assert.ok(approve())
  await show([waiting('w1')])
  assert.deepEqual(reads, ['w1', 'w1'])
  // A long input comes cut, as text; a server without the call says only the summary. The card
  // still shows, since it waits, and it can only be refused.
  for (const cut of [{ call: { title: 'otto_publish_now', input: '{"items":["…' } }, {}]) {
    await act(() => root.render(null))
    read = () => Promise.resolve(cut)
    await show([waiting('w1')])
    assert.match(box.textContent ?? '', /cannot be shown in full here/)
    assert.equal(approve(), undefined)
    await enter({ mod: true })
    assert.deepEqual(sent, [])
  }
})

const late = (id: string, more: Partial<AgentApprovalCard> = {}) =>
  waiting(id, { status: 'timed_out', toolName: 'OpenAB tool', askAgain: true, ...more })
const rows = () => [...box.querySelectorAll<HTMLElement>('[data-expired-approval]')]
const press = (row: HTMLElement | undefined, name: string) =>
  click(
    [...(row?.querySelectorAll('button') ?? [])].find((button) => button.textContent === name) as
      HTMLButtonElement | undefined,
  )

test('requests that expired in a row are one group, each says what it was, and none can be approved', async () => {
  await show([
    late('e1', {
      action: { description: 'Delete 3 folders in Projects', command: 'rm -rf a b c' },
    }),
    late('e2', { action: { title: 'mcp__drive__share', input: '{"file":"plan.pdf"}' } }),
    late('e3'),
  ])
  assert.match(box.textContent ?? '', /3 requests expired. Nothing was done./)
  assert.match(rows()[0]?.textContent ?? '', /Delete 3 folders in Projects/)
  assert.match(rows()[0]?.textContent ?? '', /rm -rf a b c/)
  assert.match(rows()[1]?.textContent ?? '', /plan\.pdf/)
  assert.match(rows()[2]?.textContent ?? '', /no way to tell what this request was/)
  assert.doesNotMatch(box.textContent ?? '', /OpenAB|Approve|Send approval|Needs your OK: /)

  await press(rows()[0], 'Ask again')
  assert.deepEqual(sent.at(-1)?.slice(1, 4), ['e1', 'team', 'again'])
  settle()
  await press(rows().at(-1), 'Dismiss')
  assert.deepEqual(sent.at(-1)?.slice(1, 4), ['e3', 'team', 'dismiss'])
  assert.equal(sent.length, 2)
})

test('an older server takes neither answer: the expired request can only be refused', async () => {
  await show([late('e1', { askAgain: undefined })])
  assert.match(box.textContent ?? '', /ask the Agent in the chat/)
  await press(rows()[0], 'Ask again')
  assert.deepEqual(sent, [])
  await press(rows()[0], 'Dismiss')
  assert.equal(sent[0]?.[3], 'reject')
})

test('a waiting request that says nothing has no approve button and no shortcut for it', async () => {
  read = () => Promise.resolve({ call: { title: 'OpenAB tool request' } })
  await show([waiting('w1', { toolName: 'OpenAB tool', askAgain: true })])
  assert.match(box.textContent ?? '', /does not say what it would do/)
  assert.equal(approve(), undefined)
  await enter({ mod: true })
  assert.deepEqual(sent, [])
})

test('the ones behind the first are named, so what waits is all in sight', async () => {
  await show([w1, w2, late('e1')], {
    runtimeState: {
      state: 'active',
      requests: ['w1', 'w2'].map((id, at) => ({
        waitId: id,
        kind: 'agent-permission',
        ref: id,
        createdAt: at,
        toolCall: { title: 'Bash', input: { command: `rm ${id}`, description: `Delete ${id}` } },
      })),
    } as Tab['runtimeState'],
  })
  assert.match(box.textContent ?? '', /Waiting for approval.*Delete w\d/)
  assert.equal(box.querySelectorAll('[data-decision-card]').length, 1)
})

test('a refused answer says so and can be sent again', async () => {
  dom.api.agentDecideToolApproval = (...args) =>
    sent.push(args) === 1 ? Promise.reject(new Error('expired')) : Promise.resolve({ ok: true })
  await show([w1])
  await click(approve())
  assert.match(box.textContent ?? '', /Could not send your answer/)
  settle()
  await click(approve())
  assert.deepEqual(sentTo(), ['w1', 'w1'])
})

test('a second Enter, or one held down, never reaches the card that takes its place', async () => {
  await show([w1, w2])
  approve()?.focus()
  await enter()
  assert.deepEqual(sentTo(), ['w1'])
  await enter({ repeat: true })
  await draw({ cards: [over, w2] })
  assert.ok(approve(), 'the second card is where the first was')
  await enter({ repeat: true })
  await enter()
  await enter({ mod: true })
  settle()
  await enter({ repeat: true })
  await enter()
  await enter({ mod: true })
  assert.deepEqual(sentTo(), ['w1'])
  approve()?.focus()
  await enter()
  assert.deepEqual(sentTo(), ['w1', 'w2'])
})

test('a double click, or a click meant for the card that just left, answers one card', async () => {
  await show([w1, w2])
  await click(approve())
  await draw({ cards: [over, w2] })
  await click(approve(), 2)
  // Another device answered the first while this click was on its way to it.
  await click(approve())
  assert.deepEqual(sentTo(), ['w1'])
  settle()
  // Slower than the pause, still the same double click.
  await click(approve(), 2)
  assert.deepEqual(sentTo(), ['w1'])
  await click(approve())
  assert.deepEqual(sentTo(), ['w1', 'w2'])
})

test('a press meant for a waiting card does not answer a live one either', async () => {
  answers.length = 0
  await show([w1])
  await click(approve())
  await draw({ cards: [over], live: 'live' })
  await click(approve(), 2)
  await click(approve())
  const plan = dom.document.createElement('button') as unknown as HTMLButtonElement

  plan.onclick = () => answers.push('plan')
  box.append(plan)
  await click(plan, 2)
  await enter({ mod: true })
  assert.deepEqual(answers, [])
  settle()
  await enter({ mod: true })
  await click(approve())
  assert.deepEqual(answers, ['live', 'live'])
  // The waiting card left by itself, answered on another device, as the click was on its way.
  await show([waiting('w3')])
  await draw({ cards: [], live: 'live' })
  await click(approve())
  assert.deepEqual(answers, ['live', 'live'])
  // And the shortcut of the live card is never the waiting one's.
  await draw({ cards: [w2], live: null })
  settle()
  await enter({ mod: true })
  assert.deepEqual(sentTo(), ['w1'])
})

test('two persisted approvals can be reviewed in reverse order after reopening', async () => {
  await show([w1, w2])
  const review = () =>
    [...box.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent === 'Review approval',
    )

  await click(review())
  await act(() => Bun.sleep(5))
  assert.equal(box.querySelectorAll('[data-decision-card]').length, 1)
  settle()
  await click(deny())
  assert.deepEqual(sentTo(), ['w2'])
  assert.equal(sent[0]?.[3], 'reject')

  // The same choice recorded from any surface takes precedence over the old transcript.
  await act(() => root.render(null))
  await show([w1, waiting('w2', { status: 'finished' })])
  assert.equal(review(), undefined)
  await click(approve())
  assert.deepEqual(sentTo(), ['w2', 'w1'])
})

test('a denied approval cannot hide another stored approval with the same tool call', async () => {
  const toolCallId = 'same-call'
  const tab = {
    messages: [
      {
        id: 'm',
        role: 'assistant',
        parts: [
          {
            type: 'tool',
            toolCallId,
            toolName: 'local_cua',
            state: 'output-error',
            approval: { id: 'openab:w1', approved: false },
            errorText: 'Permission denied',
          },
        ],
      },
    ],
  } as Partial<Tab>

  await show(
    [waiting('w1', { toolCallId, status: 'finished' }), waiting('w2', { toolCallId })],
    tab,
  )
  assert.deepEqual(reads, ['w2'])
  await click(approve())
  assert.deepEqual(sentTo(), [toolCallId])
  assert.equal((sent[0]?.[4] as { waitId: string }).waitId, 'w2')
})

test('editing the specialist requests cannot approve the old distribution', async () => {
  const title = [
    'Review requests before sending. This only approves assigning the work.',
    '',
    '1. "Designer" · "Page"',
    '"Draw the page"',
    '',
    '2. "Writer" · "Title"',
    '"Suggest a title"',
  ].join('\n')

  read = async () => ({ call: { title, input: { title, command: title } } })
  await show([waiting('nuphos-review', { toolName: 'vault_get', chatClosable: false })])
  settle()
  await click(buttons().find((button) => button.textContent === 'Edit'))
  assert.deepEqual(
    [...box.querySelectorAll('textarea')].map((el) => el.value),
    ['Draw the page', 'Suggest a title'],
  )
  assert.ok(approve()?.disabled)
  await enter({ mod: true })
  assert.deepEqual(sent, [])
  await click(deny())
  assert.equal(sent[0]?.[3], 'reject')
})
