import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, afterEach, mock, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { DecisionQuestion } from '../../components/agent/panel/decisionFormModel'
import type { UserInfo } from '../../types'
import type { AttachmentReference, AttachmentUpload } from '../files/attachment-upload'

const dom = new Window({ url: 'http://localhost/' })
const HOUR = 3_600_000
let selection: string[] = []
let expiresIn = HOUR
let onDisk = true
let lastUpload: AttachmentUpload['answer']

Object.assign(dom, {
  api: {
    selectLocalFile: async () => selection,
    readImageAttachment: async () => null,
    mexericaDictationAccount: async () => null,
    mexericaAttachmentScope: async () => 'session',
    mexericaUploadAttachment: ({ path, answer }: AttachmentUpload) =>
      new Promise<AttachmentReference>((resolve) => {
        lastUpload = answer
        if (path !== 'slow.pdf')
          resolve({
            groupId: `uploaded-${path}`,
            expiresAt: new Date(Date.now() + expiresIn).toISOString(),
            files: [{ fileName: path, status: 'ready', size: 12 }],
          })
      }),
    mexericaCancelAttachment: async () => {},
    onMexericaAttachmentProgress: () => () => {},
  },
})
const disk = {
  getItem: (key: string) => dom.localStorage.getItem(key),
  removeItem: (key: string) => dom.localStorage.removeItem(key),
  setItem: (key: string, value: string) => {
    if (!onDisk && value.length > (dom.localStorage.getItem(key)?.length ?? 0))
      throw new Error('QuotaExceededError')
    dom.localStorage.setItem(key, value)
  },
}

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  localStorage: disk,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
mock.module('../../lib/analytics', () => ({
  activeTeam: () => null,
  identifyUser: () => {},
  resetAnalytics: () => {},
  setActiveTeam: () => {},
  track: () => {},
  trackError: () => {},
}))

const { createRoot } = await import('react-dom/client')
const { setStorageAccount } = await import('../../app/accountStorage')
const { signOutLocally } = await import('../../app/signOutLocally')
const { DecisionOptions } = await import('../../components/agent/panel/DecisionOptions')
const { requestQuestion } = await import('../../components/agent/panel/replyTarget')
const { toast } = await import('../../components/ui/toast')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { answerFailed, dropUnsent, holdAnswer, unsentPlace } =
  await import('../../views/inbox/unsentAnswers')
const { savedDraft } = await import('../decision-answer-files/drafts')
const { latestDraft } = await import('./drafts')
const { ANSWER_DRAFTS_KEY, claimAnswerDrafts } = await import('./kept')

const box = dom.document.createElement('div')

dom.document.body.append(box)
let root: ReturnType<typeof createRoot> | undefined
let user: string
let revision: number
let category: 'preference' | 'approval'
let sent: DecisionAnswer[]
let questions: DecisionQuestion[] | undefined

const request = () =>
  ({
    id: 'request',
    category,
    question: 'Which deadline?',
    questions,
    revision,
    status: 'open',
    askedAt: '2026-12-20T12:00:00Z',
  }) as const
const place = () => unsentPlace('team', 'conversation', requestQuestion(request()))
const client = new QueryClient()

const card = (listed: boolean) => (
  <DecisionOptions
    questions={questions ?? [{ question: 'Which deadline?', options: [], multiSelect: false }]}
    disabled={!listed}
    typeable
    revision={listed ? revision : undefined}
    unsent={listed ? place() : undefined}
    files={
      listed && category === 'preference'
        ? { teamId: 'team', sessionId: 'conversation', requestId: 'request', revision }
        : undefined
    }
    onSubmit={(answer) => sent.push(answer)}
  />
)
/** The question in the conversation and, with `inbox`, there too. */
const show = ({ listed = true, inbox = false, conversation = true } = {}) =>
  act(async () => {
    root ??= createRoot(box as unknown as HTMLElement)
    root.render(
      <QueryClientProvider client={client}>
        <CurrentUserContext.Provider value={{ id: user } as UserInfo}>
          {conversation && <section key="conversation">{card(listed)}</section>}
          {inbox && <section key="inbox">{card(listed)}</section>}
        </CurrentUserContext.Provider>
      </QueryClientProvider>,
    )
  })

/** The app closes with the card on screen: nothing in memory is left, and nothing is cleaned up. */
async function quit() {
  const kept = dom.localStorage.getItem(ANSWER_DRAFTS_KEY)

  await act(async () => root?.unmount())
  root = undefined
  if (kept === null) dom.localStorage.removeItem(ANSWER_DRAFTS_KEY)
  else dom.localStorage.setItem(ANSWER_DRAFTS_KEY, kept)
  holdAnswer(place())
  setStorageAccount(null)
  latestDraft(place())
  savedDraft('')
}
async function open(who = user) {
  user = who
  setStorageAccount(`${who}@fixture`)
  claimAnswerDrafts(who)
}
async function reopen(who = user) {
  await quit()
  await open(who)
  await show()
}

const screen = (at = 0) => box.querySelectorAll('section')[at]!
const editor = (at = 0) =>
  screen(at).querySelector<InstanceType<typeof dom.HTMLElement>>('[contenteditable], input')!
const text = (at = 0) => {
  const field = editor(at)

  return field instanceof dom.HTMLInputElement ? field.value : field.textContent
}
const write = (words: string, at = 0) =>
  act(async () => {
    editor(at).textContent = words
    editor(at).dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
const click = (label: string, at = 0) =>
  act(async () => {
    const button = [...screen(at).querySelectorAll('button')].find(
      (b) => b.textContent === label || b.getAttribute('aria-label') === label,
    )

    assert.ok(button, label)
    button.click()
  })
const attach = async (path: string, at = 0) => {
  selection = [path]
  await click('Attach files', at)
}
const page = () => screen().textContent
const kept = () => dom.localStorage.getItem(ANSWER_DRAFTS_KEY) ?? ''

beforeEach(async () => {
  dom.localStorage.clear()
  sent = []
  revision = 1
  questions = undefined
  category = 'preference'
  expiresIn = HOUR
  onDisk = true
  lastUpload = undefined
  await open('ana')
  await show()
})
afterEach(async () => {
  dropUnsent('request')
  await quit()
})

test('closing the app keeps the words and the files of an answer, ready to send', async () => {
  await write('friday')
  await attach('plan.pdf')
  await reopen()
  assert.equal(text(), 'friday')
  assert.match(page(), /Answer draft restored/)
  assert.match(page(), /plan\.pdf.*Ready/)
  await click('Send')
  assert.deepEqual(sent, [{ text: 'friday', attachments: ['uploaded-plan.pdf'] }])
})

test('the card drawn before its question is listed still gets the answer', async () => {
  await write('friday')
  await quit()
  await open()
  await show({ listed: false })
  await show()
  assert.equal(text(), 'friday')
  assert.match(page(), /Answer draft restored/)
  assert.doesNotMatch(page(), /changed this question/)
})

test('a file cut off by closing, or no longer on the server, is not ready and can be retried', async () => {
  await attach('slow.pdf')
  await reopen()
  assert.match(page(), /slow\.pdf.*Upload failed.*Retry/)
  await click('Remove')
  expiresIn = -1
  await attach('old.pdf')
  await reopen()
  assert.doesNotMatch(page(), /slow\.pdf|Ready/)
  assert.match(page(), /old\.pdf.*Retry/)
  expiresIn = HOUR
  await click('Retry')
  assert.match(page(), /old\.pdf.*Ready/)
})

test('an answer refused, or still on its way as the app closes, is there again', async () => {
  await write('friday')
  await click('Send')
  await reopen()
  assert.equal(text(), 'friday')
  await click('Send')
  await act(async () => answerFailed('request', undefined))
  await write('monday')
  await reopen()
  assert.equal(text(), 'monday')
})

test('an answer sent, discarded or emptied does not come back', async () => {
  await write('friday')
  await attach('plan.pdf')
  await click('Send')
  dropUnsent('request')
  assert.doesNotMatch(kept(), /friday|plan\.pdf/)
  await reopen()
  assert.equal(text(), '')

  await write('friday')
  await attach('plan.pdf')
  await reopen()
  await click('Discard draft')
  assert.doesNotMatch(kept(), /friday|plan\.pdf/)
  await reopen()
  assert.equal(text(), '')
  assert.doesNotMatch(page(), /plan\.pdf|restored/)

  await write('friday')
  await write('')
  await reopen()
  assert.equal(text(), '')
})

test('a question the Agent changed meanwhile opens empty', async () => {
  await write('friday')
  await attach('plan.pdf')
  await quit()
  revision = 2
  await open()
  await show()
  assert.equal(text(), '')
  assert.doesNotMatch(page(), /plan\.pdf|restored/)
})

const deadline = { question: 'Which deadline?', options: [], multiSelect: false }
const format = { question: 'Which format?', options: ['PDF', 'Slides'], multiSelect: false }
const warning = /The Agent changed this question/

const fields = () =>
  [...screen().querySelectorAll('fieldset')].map((field) => ({
    question: field.querySelector('legend > span.flex-1')?.textContent,
    words: field.querySelector('[contenteditable]')?.textContent,
    picked: field.querySelector('[aria-checked="true"]')?.textContent,
    files: field.textContent,
  }))

for (const change of ['reordered', 'reworded'] as const) {
  test(`the ${change} card restores what was on screen, with the warning, without another edit`, async () => {
    await quit()
    await open()
    questions = [deadline, format]
    await show({ inbox: true, conversation: false })
    await write('friday')
    await attach('plan.pdf')
    await click('PDF')

    const next = { ...deadline, question: 'Which delivery date?' }

    revision = 2
    questions = change === 'reordered' ? [format, deadline] : [next, format]
    await show({ inbox: true, conversation: false })
    assert.match(page(), warning)
    assert.equal(text(), 'friday')

    await reopen()
    assert.equal(text(), 'friday')
    assert.match(page(), warning)
    await show({ inbox: true, conversation: false })
    const answer = fields().find(
      (field) => field.question === questions?.find((q) => !q.options.length)?.question,
    )

    assert.equal(answer?.words, 'friday')
    assert.match(page(), warning)
    assert.equal(fields().find((field) => field.question === format.question)?.picked, undefined)
    if (change === 'reordered') {
      assert.doesNotMatch(fields()[0]?.files ?? '', /plan\.pdf/)
      assert.match(answer?.files ?? '', /plan\.pdf.*Retry/)
      assert.deepEqual(lastUpload, { requestId: 'request', revision: 1, index: 0 })
      await click('Retry')
      assert.deepEqual(lastUpload, { requestId: 'request', revision: 2, index: 1 })
    } else {
      assert.doesNotMatch(page(), /plan\.pdf.*Ready/)
    }
    assert.deepEqual(sent, [])
  })
}

test('a question removed from a card leaves text to copy, never an answer to the other question', async () => {
  const info = spyOn(toast, 'info')

  try {
    await quit()
    await open()
    questions = [deadline, format]
    await show()
    await write('friday')
    revision = 2
    questions = [format]
    await show()
    assert.match(page(), warning)
    assert.equal(screen().querySelector('[contenteditable], input'), null)
    assert.deepEqual(sent, [])
    assert.equal(info.mock.calls[0]?.[1], 'friday')
    assert.equal(info.mock.calls[0]?.[2]?.action?.label, 'Copy')

    await reopen()
    assert.match(page(), warning)
    assert.equal(screen().querySelector('[contenteditable], input'), null)
    assert.deepEqual(sent, [])
  } finally {
    info.mockRestore()
  }
})

test('a card still at the version before does not lose the answer to the newer one', async () => {
  revision = 2
  await show()
  await write('friday')
  await quit()
  await open()
  revision = 1
  await show()
  assert.equal(text(), '')
  await quit()
  await open()
  revision = 2
  await show()
  assert.equal(text(), 'friday')
})

test('an edit in an older card does not overwrite the revised copy', async () => {
  await write('friday')
  revision = 2
  await show()
  await quit()
  await open()
  revision = 1
  await show()
  await write('monday')
  await quit()
  await open()
  revision = 2
  await show()
  assert.equal(text(), 'friday')
  assert.match(page(), warning)
})

test('both cards write the same copy, and the last words win', async () => {
  await show({ inbox: true })
  await write('friday')
  await write('thursday, corrected', 1)
  await attach('plan.pdf', 1)
  await reopen()
  assert.equal(text(), 'thursday, corrected')
  assert.match(page(), /plan\.pdf/)
})

test('another window gets the newest words, and never puts older ones back', async () => {
  await write('friday')
  const other = kept().replace('friday', 'monday')

  dom.localStorage.setItem(ANSWER_DRAFTS_KEY, other)
  await act(async () =>
    dom.dispatchEvent(new dom.StorageEvent('storage', { key: ANSWER_DRAFTS_KEY })),
  )
  assert.equal(text(), 'monday')
  await attach('plan.pdf')
  await reopen()
  assert.equal(text(), 'monday')

  // Sent from the other window.
  dom.localStorage.setItem(ANSWER_DRAFTS_KEY, '{"owner":"ana","words":{},"files":{}}')
  await show({ inbox: true })
  assert.equal(text(1), '')
})

test('with no room on disk the words stay in the window, and no older ones come back', async () => {
  await write('friday')
  onDisk = false
  await write('thursday, corrected at length')
  await show({ inbox: true })
  assert.equal(text(1), 'thursday, corrected at length')
  await reopen()
  assert.equal(text(), '')
})

test('another account, or signing out, leaves nothing behind', async () => {
  await write('friday')
  await reopen('bia')
  assert.equal(text(), '')
  assert.doesNotMatch(kept(), /friday/)
  await reopen('ana')
  assert.equal(text(), '')

  await write('friday')
  const undo = signOutLocally()

  assert.equal(dom.localStorage.getItem(ANSWER_DRAFTS_KEY), null)
  await write('monday')
  assert.equal(dom.localStorage.getItem(ANSWER_DRAFTS_KEY), null)
  undo({ id: 'ana' } as UserInfo)
  await reopen()
  assert.equal(text(), 'friday')
})

test('an approval is never kept', async () => {
  await quit()
  category = 'approval'
  await open()
  await show()
  await click('Reply…')
  await act(async () => {
    const field = editor() as unknown as HTMLInputElement

    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      'friday',
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  assert.equal(text(), 'friday')
  assert.doesNotMatch(kept(), /friday/)
})
