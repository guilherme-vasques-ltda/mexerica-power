// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, Activity } from 'react'

import type { Root } from 'react-dom/client'
import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AttachmentReference, AttachmentUpload } from '../files/attachment-upload'
import type { UserInfo } from '../../types'

const { DecisionOptions } = await import('../../components/agent/panel/DecisionOptions')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { answerFailed, dropUnsent } = await import('../../views/inbox/unsentAnswers')

const dom = new Window()
let selection: string[] = []
let answers: DecisionAnswer[] = []

Object.assign(dom, {
  api: {
    selectLocalFile: async () => selection,
    readImageAttachment: async () => null,
    mexericaDictationAccount: async () => null,
    mexericaAttachmentScope: async () => 'session',
    mexericaUploadAttachment: ({ path }: AttachmentUpload) =>
      new Promise<AttachmentReference>((resolve) => {
        if (path === 'slow.pdf') return
        resolve({
          groupId: path,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          files: [{ fileName: path, status: 'ready', size: 12 }],
        })
      }),
    mexericaCancelAttachment: async () => {},
    onMexericaAttachmentProgress: () => () => {},
  },
})
const values = {
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}
const originals = Object.keys(values).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)

for (const [key, value] of Object.entries(values))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')

const place = { teamId: 'team', sessionId: 'conversation', requestId: 'question' }
let revision = 1
let box: HTMLElement
let root: Root

beforeEach(() => {
  answers = []
  revision = 1
  box = dom.document.createElement('div') as unknown as HTMLElement
  dom.document.body.append(box as never)
  root = createRoot(box)
})
afterEach(async () => {
  await act(async () => root.unmount())
  dropUnsent(place.requestId)
})
afterAll(async () => {
  await dom.happyDOM.close()
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})

const card = () => (
  <DecisionOptions
    unsent={{ id: place.requestId, scope: 'question', of: String(revision) }}
    questions={[{ question: `Deadline ${revision}?`, options: [], multiSelect: false }]}
    disabled={false}
    typeable
    files={{ ...place, revision }}
    revision={revision}
    onSubmit={(answer) => answers.push(answer)}
  />
)
const client = new QueryClient()

/** The conversation is kept off screen, as RetainedConversations does; the Inbox opens afresh. */
const show = (screen: 'conversation' | 'inbox') =>
  act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <CurrentUserContext.Provider value={{ id: 'owner' } as UserInfo}>
          <Activity mode={screen === 'conversation' ? 'visible' : 'hidden'}>
            <section data-screen="conversation">{card()}</section>
          </Activity>
          {screen === 'inbox' && <section data-screen="inbox">{card()}</section>}
        </CurrentUserContext.Provider>
      </QueryClientProvider>,
    ),
  )
const on = (screen: string) => box.querySelector<HTMLElement>(`[data-screen="${screen}"]`)!
const click = (screen: string, text: string) =>
  act(async () => {
    const target = [...on(screen).querySelectorAll('button')].find((b) => b.textContent === text)

    expect(target).toBeDefined()
    target!.click()
  })
const write = (screen: string, text: string) =>
  act(async () => {
    const editor = on(screen).querySelector<HTMLElement>('[contenteditable]')!

    editor.textContent = text
    editor.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
const attach = async (screen: string, file: string) => {
  selection = [file]
  await click(screen, 'Attach files')
}

async function answerInBoth() {
  await show('conversation')
  await write('conversation', 'friday')
  await attach('conversation', 'first.pdf')
  await show('inbox')
  expect(on('inbox').textContent).toContain('first.pdf')
}

test('an answer corrected in the Inbox is the one the conversation shows and sends', async () => {
  await answerInBoth()
  await write('inbox', 'thursday, corrected')
  await attach('inbox', 'second.pdf')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toBe(
    'thursday, corrected',
  )
  await click('conversation', 'Send')
  expect(answers).toEqual([
    { text: 'thursday, corrected', attachments: ['first.pdf', 'second.pdf'] },
  ])
})

test('an answer discarded in the Inbox does not come back in the conversation', async () => {
  await answerInBoth()
  await click('inbox', 'Discard draft')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toBe('')
  expect(on('conversation').textContent).not.toContain('first.pdf')
})

test('a correction sent from the Inbox stays after leaving it, even if the send fails', async () => {
  await answerInBoth()
  await write('inbox', 'thursday, corrected')
  await click('inbox', 'Send')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toBe(
    'thursday, corrected',
  )
  await act(async () => answerFailed(place.requestId, undefined))
  await show('inbox')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toBe(
    'thursday, corrected',
  )
})

test('an answer nobody changed elsewhere is kept as it was, without a notice', async () => {
  await answerInBoth()
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toBe('friday')
  expect(on('conversation').textContent).toContain('first.pdf')
  expect(on('conversation').textContent).not.toContain('Answer draft restored')
})

test.each([
  ['inbox', 'conversation'],
  ['conversation', 'inbox'],
] as const)(
  'a file still uploading in the %s can be retried at once in the %s',
  async (from, to) => {
    await show('conversation')
    await show(from)
    await attach(from, 'slow.pdf')
    await show(to)
    expect(on(to).textContent).toContain('slow.pdf')
    expect([...on(to).querySelectorAll('button')].map((b) => b.textContent)).toContain('Retry')
  },
)

test('a question revised after a correction never brings the older answer back', async () => {
  await answerInBoth()
  await write('inbox', 'thursday, corrected')
  revision = 2
  await show('inbox')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).not.toContain('friday')

  await show('inbox')
  await write('inbox', 'monday')
  revision = 3
  await show('inbox')
  await write('inbox', 'tuesday')
  revision = 4
  await show('inbox')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toMatch(
    /^(tuesday)?$/u,
  )
})

test('a correction sent as the question changed leaves no older answer behind', async () => {
  await answerInBoth()
  await write('inbox', 'thursday, corrected')
  await click('inbox', 'Send')
  revision = 2
  await act(async () => answerFailed(place.requestId, 'decision_changed'))
  await show('inbox')
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).not.toContain('friday')
})

test('words typed here stay through two versions of the question', async () => {
  await show('conversation')
  await write('conversation', 'friday')
  revision = 2
  await show('conversation')
  revision = 3
  await show('conversation')
  expect(on('conversation').querySelector('[contenteditable]')?.textContent).toBe('friday')
})
