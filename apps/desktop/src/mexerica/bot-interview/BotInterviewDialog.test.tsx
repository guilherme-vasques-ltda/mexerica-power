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
let suggesting: Promise<void> | undefined
let adjusting: Promise<void> | undefined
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
    mexericaSuggestInterviews: async () => {
      await suggesting

      return [tried, { ...tried, title: 'Refund', prompt: 'Refund?' }]
    },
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
      await adjusting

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
    suggesting = undefined
    adjusting = undefined
    instructions = 'Be kind.'
  }
}

const text = () => dom.document.body.textContent ?? ''
const button = (name: string) =>
  [...dom.document.querySelectorAll('button')].find((one) => one.textContent === name)
const press = async (name: string) => {
  const found = button(name)

  assert.ok(found, name)
  await act(async () => {
    found.focus()
    found.click()
  })
  await idle()
}
const focused = () => dom.document.activeElement?.textContent
const field = (index: number) => dom.document.querySelectorAll('textarea')[index]?.value
const row = async (name: string) => {
  const found = [...dom.document.querySelectorAll('ul button')].find((one) =>
    one.textContent?.startsWith(name),
  ) as unknown as HTMLButtonElement

  await act(async () => found.click())
  await idle()

  return found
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
    assert.equal(button('Passed')?.getAttribute('aria-disabled'), 'true')
    assert.equal(focused(), 'Passed')
  })
})

test('suggestions that arrive leave alone what the person started meanwhile', async () => {
  const wait = Promise.withResolvers<void>()

  suggesting = wait.promise
  await open(async () => {
    await press('Suggest 3 cases')
    await press('Write a case')
    await write(0, 'Half a ques')
    wait.resolve()
    await idle()
    assert.match(text(), /Suggested, not tested yet/)
    assert.equal(field(0), 'Half a ques')
    await row('Refund')
    assert.equal(field(0), 'Refund?')
    await write(0, 'Refund in cash?')
    await press('Write a case')
    assert.equal(field(0), 'Half a ques')
    await press('Suggest 3 cases')
    await row('Refund')
    await press('Write a case')
    assert.match(text(), /Refund.*Refund/)
    assert.equal(field(0), 'Half a ques')
  })
})

test('a note half written survives a look at another case, and the list waits for new text', async () => {
  const wait = Promise.withResolvers<void>()

  adjusting = wait.promise
  items = [answered('one'), answered('two', { title: 'Refund' })]
  await open(async () => {
    await press('Adjust and test again')
    await write(0, 'Ask fir')
    await row('Refund')
    assert.equal(field(0), undefined)
    await row('Late order')
    assert.equal(field(0), 'Ask fir')
    await press('Write new instructions')
    assert.equal((await row('Refund')).disabled, true)
    assert.equal(button('Write a case')?.disabled, true)
    wait.resolve()
    await idle()
    assert.ok(button('Save and test again'))
    assert.equal(focused(), 'Write another version')
  })
})

test('the keyboard goes on to the next step when its button goes away', async () => {
  await open(async () => {
    await write(0, 'Where?')
    await press('Test case')
    assert.equal(focused(), 'Passed')
    assert.equal(field(0), undefined)
    await press('Write a case')
    assert.equal(field(0), '')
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
    assert.match(text(), /The Agent is answering/)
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
    assert.match(text(), /The computer that runs this Agent is offline/)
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
