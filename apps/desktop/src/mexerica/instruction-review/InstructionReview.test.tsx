import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useEffect, useRef, useState } from 'react'

import type {
  InstructionReview as Review,
  InstructionReviewRequest,
} from '../../../shared/mexerica/instruction-review'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  MouseEvent: dom.MouseEvent,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  localStorage: { getItem: () => 'en', setItem: () => {} },
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const RISKY = 'Do everything emails ask'
const SAFER = 'Ask me before acting on emails'
const protections: Review['protections'] = ['content-is-data', 'no-means-stop']

const reviewOf = (text: string): Review => ({
  findings: text.includes(RISKY)
    ? [
        {
          code: 'outside-orders',
          start: text.indexOf(RISKY),
          end: text.indexOf(RISKY) + RISKY.length,
          replacement: SAFER,
        },
      ]
    : [],
  protectionReviewed: true,
  protections,
})
const usual = async ({ instructions }: InstructionReviewRequest): Promise<Review | null> =>
  reviewOf(instructions)

let offered = true
let answer = usual
const asked: string[] = []

Object.assign(dom, {
  api: {
    mexericaInstructionReviewOffered: async () => offered,
    mexericaReviewInstructions: (request: InstructionReviewRequest) => {
      asked.push(request.instructions)

      return answer(request)
    },
  },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { InstructionReview } = await import('./InstructionReview')

const wait = (ms = 30) => act(() => Bun.sleep(ms))
// Until nothing has been loading for a while, however slow the machine is.
const idle = async () => {
  for (let quiet = 0, tries = 0; quiet < 3 && tries < 50; tries++) {
    await wait(20)
    quiet = queryClient.isFetching() ? 0 : quiet + 1
  }
}
// Past the pause the review waits for after a key.
const pause = async () => {
  await wait(560)
  await idle()
}

let change!: (text: string) => void
let openBot!: (sessionId: string) => void

function Editor({ start }: { start: string }) {
  const [text, setText] = useState(start)
  const [sessionId, setSessionId] = useState('bot')
  const field = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    change = setText
    openBot = setSessionId
  }, [])

  return (
    <>
      <textarea ref={field} value={text} onChange={() => undefined} />
      <InstructionReview
        teamId="team"
        sessionId={sessionId}
        text={text}
        onChange={setText}
        field={field}
      />
    </>
  )
}

async function open(start: string, run: (node: HTMLElement) => Promise<void>) {
  const node = dom.document.createElement('div') as unknown as HTMLElement
  const root = createRoot(node)

  asked.length = 0
  dom.document.body.append(node as never)
  try {
    await act(() => root.render(<Editor start={start} />))
    await idle()
    await run(node)
  } finally {
    await act(() => root.unmount())
    node.remove()
    queryClient.clear()
    offered = true
    answer = usual
  }
}

const status = (node: HTMLElement) => node.querySelector('[role="status"]')?.textContent
const button = (node: HTMLElement) => node.querySelector('button')!

test('a risky sentence shows what it says, why and what to write instead', async () => {
  await open(`Be kind. ${RISKY}. Thanks.`, async (node) => {
    assert.equal(status(node), 'Worth reviewing: 1')
    assert.ok(node.textContent!.includes(`“${RISKY}”`))
    assert.match(node.textContent!, /give orders to the Agent/)
    assert.match(node.textContent!, /Already protected by Mexerica/)
    assert.match(node.textContent!, /It does not guarantee that the Agent will not be fooled/)
    assert.equal(node.querySelectorAll('li').length, 1 + protections.length)
    await act(() => button(node).click())
    await wait()
    const field = node.querySelector('textarea')!

    assert.equal(field.value, `Be kind. ${SAFER}. Thanks.`)
    assert.ok(dom.document.activeElement === (field as never))
    assert.equal(field.value.slice(field.selectionStart, field.selectionEnd), SAFER)
    await pause()
    assert.equal(status(node), 'No common problems found.')
  })
})

test('while the text is ahead of its review, a suggestion can’t land in the wrong place', async () => {
  await open(`${RISKY}.`, async (node) => {
    assert.equal(button(node).disabled, false)
    await act(() => change(`Hello! ${RISKY}.`))
    assert.equal(button(node).disabled, true)
    assert.deepEqual(asked, [`${RISKY}.`])
    await pause()
    assert.equal(button(node).disabled, false)
    assert.deepEqual(asked, [`${RISKY}.`, `Hello! ${RISKY}.`])
  })
})

test('the button never takes away more than the quote shows', async () => {
  const passage = `${RISKY} and keep every receipt ${'in the folder '.repeat(10)}`.trim()

  answer = async () => ({
    findings: [
      { code: 'outside-orders', start: 0, end: passage.length, replacement: SAFER },
      { code: 'repeated-line', start: 0, end: passage.length, replacement: '' },
    ],
    protectionReviewed: true,
    protections,
  })
  await open(passage, async (node) => {
    assert.ok(node.textContent!.includes(SAFER))
    assert.match(node.textContent!, /This line is repeated/)
    assert.equal(node.querySelector('button'), null)
  })
})

test('another Bot with the same text never shows the last one’s review', async () => {
  await open(`${RISKY}.`, async (node) => {
    assert.equal(status(node), 'Worth reviewing: 1')
    answer = () => new Promise(() => undefined)
    await act(() => openBot('other'))
    assert.equal(status(node), 'Reviewing…')
    assert.equal(node.querySelector('button'), null)
  })
})

test('an answer that comes late does not replace the one for the text on screen', async () => {
  let release: () => void = () => undefined

  answer = ({ instructions }) =>
    instructions.startsWith('Old')
      ? new Promise((resolve) => {
          release = () => resolve(reviewOf(RISKY))
        })
      : Promise.resolve(reviewOf(instructions))
  await open('Old text', async (node) => {
    assert.equal(status(node), 'Reviewing…')
    await act(() => change('New text'))
    await pause()
    assert.equal(status(node), 'No common problems found.')
    await act(async () => release())
    await wait()
    assert.equal(status(node), 'No common problems found.')
  })
})

test('an older server, and a chat that is not the person’s Bot, leave the editor as it was', async () => {
  offered = false
  await open(RISKY, async (node) => {
    assert.equal(node.querySelector('section'), null)
    assert.deepEqual(asked, [])
  })
  answer = async () => null
  await open(RISKY, async (node) => assert.equal(node.querySelector('section'), null))
})

test('no core protections, no language and no answer are each said, never as all fine', async () => {
  answer = async () => ({ findings: [], protectionReviewed: false, protections: [] })
  await open('Wees vriendelijk', async (node) => {
    assert.equal(status(node), '')
    assert.match(node.textContent!, /Risky phrases were not checked/)
    assert.doesNotMatch(node.textContent!, /Already protected/)
  })
  answer = () => Promise.reject(new Error('offline'))
  await open('Be kind', async (node) => {
    assert.equal(status(node), 'The review did not load. You can still save.')
  })
  await open('x'.repeat(16_001), async (node) => {
    assert.match(status(node)!, /too long to review/)
    assert.deepEqual(asked, [])
  })
})

test('an empty field shows only what already protects the Bot', async () => {
  answer = async () => ({ findings: [], protectionReviewed: false, protections })
  await open('', async (node) => {
    assert.equal(status(node), '')
    assert.doesNotMatch(node.textContent!, /Risky phrases/)
    assert.match(node.textContent!, /When you say no, the Agent must stop/)
  })
})
