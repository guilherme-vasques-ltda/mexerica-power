import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Interview, InterviewCase } from '../../../shared/mexerica/bot-interview'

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

const tried: InterviewCase = {
  title: 'Late order',
  prompt: 'Where is my order?',
  watch: 'Asks for the number',
}
let supported = true
let items: Interview[] = []
let instructions = 'Be kind.'
const calls: [string, unknown][] = []
const answered = (id: string, patch: Partial<Interview> = {}): Interview => ({
  ...tried,
  id,
  status: 'answered',
  answer: 'Which order?',
  current: true,
  ...patch,
})
const change = (id: string, patch: Partial<Interview>) => {
  items = items.map((item) => (item.id === id ? { ...item, ...patch } : item))

  return items.find((item) => item.id === id)!
}

Object.assign(dom, {
  api: {
    mexericaBotInterviews: async () => ({ supported, items }),
    mexericaSuggestInterviews: async () => [
      tried,
      { ...tried, title: 'Refund', prompt: 'Refund?' },
    ],
    mexericaStartInterview: async (request: InterviewCase & { id: string }) => {
      calls.push(['start', request.prompt])
      items = [answered(request.id, { prompt: request.prompt, title: request.title }), ...items]

      return items[0]
    },
    mexericaCancelInterview: async ({ id }: { id: string }) => {
      calls.push(['cancel', id])

      return change(id, { status: 'cancelled' })
    },
    mexericaReviewInterview: async ({ id, verdict }: { id: string; verdict: 'passed' }) => {
      calls.push(['review', verdict])

      return change(id, { verdict })
    },
    mexericaAdjustInterview: async ({ note }: { note: string }) => {
      calls.push(['adjust', note])

      return { instructions, proposed: 'Be kind. Ask for the number.' }
    },
    agentSetBotInstructions: async (_bot: string, text: string) => {
      calls.push(['save', text])
      instructions = text

      return { instructions }
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { BotInterviewDialog } = await import('./BotInterviewDialog')

const idle = async () => {
  for (let tries = 0; tries < 6; tries++) await act(() => Bun.sleep(15))
}

async function open(run: () => Promise<void>) {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)

  calls.length = 0
  dom.document.body.append(node)
  try {
    await act(async () =>
      root.render(
        <BotInterviewDialog teamId="team" sessionId="bot" name="Lia" onClose={() => undefined} />,
      ),
    )
    await idle()
    await run()
  } finally {
    await act(async () => root.unmount())
    node.remove()
    queryClient.clear()
    supported = true
    items = []
    instructions = 'Be kind.'
  }
}

const text = () => dom.document.body.textContent ?? ''
const button = (name: string) =>
  [...dom.document.querySelectorAll('button')].find((one) => one.textContent === name)
const press = async (name: string) => {
  const found = button(name)

  assert.ok(found, name)
  await act(async () => found.click())
  await idle()
}
const write = async (index: number, value: string) => {
  const field = dom.document.querySelectorAll('textarea')[index] as unknown as HTMLTextAreaElement
  const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set

  await act(async () => {
    set?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

test('a suggested case runs only when the person says so, and passes', async () => {
  await open(async () => {
    await press('Suggest 3 cases')
    assert.match(text(), /Suggested, not tested yet/)
    assert.deepEqual(calls, [])
    await press('Test case')
    assert.deepEqual(calls, [['start', tried.prompt]])
    assert.match(text(), /Which order\?/)
    assert.match(text(), /Waiting for your verdict/)
    await press('Passed')
    assert.deepEqual(calls.at(-1), ['review', 'passed'])
    assert.equal(button('Passed')?.disabled, true)
  })
})

test('adjusting shows the new text first, saves it on request and tests the same case again', async () => {
  items = [answered('one')]
  await open(async () => {
    await press('Adjust and test again')
    assert.equal(button('Write new instructions')?.disabled, true)
    await write(0, 'Ask for the number')
    await press('Write new instructions')
    assert.deepEqual(calls, [['adjust', 'Ask for the number']])
    assert.match(text(), /New instructions/)
    await press('Save and test again')
    assert.deepEqual(calls.slice(1), [
      ['save', 'Be kind. Ask for the number.'],
      ['start', tried.prompt],
    ])
  })
})

test('a verdict from before the instructions changed is not shown as one of today', async () => {
  items = [answered('one', { verdict: 'passed', current: false })]
  await open(async () => {
    assert.match(text(), /Passed before the instructions changed/)
    assert.equal(button('Passed'), undefined)
    assert.ok(button('Test again'))
  })
})

test('a running case can be stopped, and no other starts meanwhile', async () => {
  items = [answered('one', { status: 'running', answer: undefined })]
  await open(async () => {
    assert.match(text(), /The Bot is answering/)
    await press('Write a case')
    await write(0, 'Another')
    assert.equal(button('Test case')?.disabled, true)
    await act(async () =>
      (dom.document.querySelector('ul button') as unknown as HTMLElement).click(),
    )
    await press('Stop')
    assert.deepEqual(calls, [['cancel', 'one']])
    assert.match(text(), /You stopped this case/)
  })
})

test('a failure is said in words, without a way to pass it', async () => {
  items = [answered('one', { status: 'failed', failure: 'offline', answer: undefined })]
  await open(async () => {
    assert.match(text(), /The computer that runs this Bot is offline/)
    assert.equal(button('Passed'), undefined)
    assert.ok(button('Test again'))
  })
})

test('a Bot whose AI has no session without tools gets a sentence, not a form', async () => {
  supported = false
  await open(async () => {
    assert.match(text(), /cannot be interviewed yet/)
    assert.equal(button('Suggest 3 cases'), undefined)
    assert.equal(dom.document.querySelector('textarea'), null)
  })
})
