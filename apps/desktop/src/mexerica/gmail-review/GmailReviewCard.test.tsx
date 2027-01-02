// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { PendingReview, ReviewDecision, ReviewList } from './contract'

// Run with: cd apps/desktop && bun test src/mexerica/gmail-review/GmailReviewCard.test.tsx

await import('../../i18n')
const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  Event: dom.Event,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const review: PendingReview = {
  approvalId: '8d7f2b0e-2f61-4c55-9a51-2f7f1c0e9a10',
  kind: 'gmail.send.v1',
  revision: 'gmail.send.v1:abc',
  expiresAt: '2026-12-15T12:10:00.000Z',
  from: 'owner@example.test',
  to: 'ana@example.test',
  subject: '<b>Weekly</b> report',
  body: 'Hi Ana,\n<img src=x onerror=alert(1)>',
  status: 'pending',
}
const second: PendingReview = { ...review, approvalId: 'second-review', subject: 'Second' }

type Decide = (decision: ReviewDecision) => Promise<unknown>
let list: ReviewList | null
let decide: Decide
let decisions: { sessionId: string; approvalId: string; decision: ReviewDecision }[]
let reads: string[]
let readAnswer: () => Promise<unknown>

const refusal = (code: string, details?: object) =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ message: 'server text', code, details })}`)

Object.assign(dom, {
  api: {
    mexericaGmailReviews: async () => list,
    mexericaGmailReview: async (_s: string, _t: string, id: string) => {
      reads.push(id)

      return readAnswer()
    },
    mexericaDecideGmailReview: async (
      sessionId: string,
      _teamId: string,
      approvalId: string,
      decision: ReviewDecision,
    ) => {
      decisions.push({ sessionId, approvalId, decision })

      return decide(decision)
    },
  },
})

const { GmailReviewPanel } = await import('./GmailReviewPanel')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { createRoot } = await import('react-dom/client')

const settle = () => act(async () => new Promise((r) => setTimeout(r, 30)))
const close = (root: { unmount: () => void }) => act(async () => root.unmount())
const user = (id: string) => ({ id, name: 'Owner', email: 'o@example.test', username: 'o' })

beforeEach(() => {
  list = { version: 1, enabled: true, pending: [review], nextCursor: null, receipts: [] }
  decisions = []
  reads = []
  decide = async () => ({ approvalId: review.approvalId, status: 'sent' })
  readAnswer = async () => review
})

async function render(sessionId = 's1', userId = 'u1') {
  const host = document.createElement('div') as unknown as HTMLElement

  document.body.append(host as never)
  const root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const draw = async (session: string, uid: string) => {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(
            CurrentUserContext.Provider,
            { value: user(uid) },
            createElement(GmailReviewPanel, { teamId: 'a'.repeat(24), sessionId: session }),
          ),
        ),
      )
    })
    await settle()
  }

  await draw(sessionId, userId)

  return { host, root, draw }
}

const button = (host: HTMLElement, label: string) => {
  const found = [...host.querySelectorAll('button')].find((b) => b.textContent === label)

  if (!found) throw new Error(`no button ${label}`)

  return found as HTMLButtonElement
}
const click = async (host: HTMLElement, label: string) => {
  await act(async () => {
    button(host, label).click()
  })
  await settle()
}
const type = async (field: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const proto = Object.getPrototypeOf(field) as object
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set

    setter?.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}

test('shows the sender, the address and the text as inert text, never as markup', async () => {
  const { host, root } = await render()

  expect(host.textContent).toContain('owner@example.test')
  expect(host.textContent).toContain('ana@example.test')
  expect(host.textContent).toContain('<b>Weekly</b> report')
  expect(host.innerHTML).toContain('&lt;img src=x onerror=alert(1)&gt;')
  expect(host.querySelector('img')).toBeNull()
  expect(host.querySelector('b')).toBeNull()
  expect(host.textContent).toContain('Approving sends the email right away.')
  // The sender and the address can never be edited.
  await click(host, 'Edit')
  expect(host.querySelectorAll('input')).toHaveLength(1)
  expect(host.querySelectorAll('textarea')).toHaveLength(1)
  await close(root)
})

test('approving the original sends the revision alone and says it went out', async () => {
  const { host, root } = await render()

  await click(host, 'Approve and send')
  expect(decisions).toEqual([
    {
      sessionId: 's1',
      approvalId: review.approvalId,
      decision: { revision: review.revision, decision: 'allow' },
    },
  ])
  expect(host.textContent).toContain('Email sent.')
  expect(host.textContent).not.toContain('Approve and send')
  await close(root)
})

test('editing moves the focus, sends only subject and text, and cancel restores both', async () => {
  const { host, root } = await render()

  await click(host, 'Edit')
  const subject = host.querySelector('input') as HTMLInputElement

  expect(document.activeElement).toBe(subject as never)
  expect(button(host, 'Edit and approve').disabled).toBe(true)
  await type(subject, 'New subject')
  await click(host, 'Cancel edit')
  expect(document.activeElement?.textContent).toBe('Edit')
  expect(host.textContent).toContain('<b>Weekly</b> report')
  await click(host, 'Edit')
  await type(host.querySelector('input') as HTMLInputElement, 'New subject')
  await type(host.querySelector('textarea') as HTMLTextAreaElement, 'New text')
  await click(host, 'Edit and approve')
  expect(decisions[0]?.decision).toEqual({
    revision: review.revision,
    decision: 'edit_allow',
    edit: { subject: 'New subject', body: 'New text' },
  })
  await close(root)
})

test('rejecting sends nothing else and says so', async () => {
  decide = async () => ({ approvalId: review.approvalId, status: 'rejected' })
  const { host, root } = await render()

  await click(host, 'Reject')
  expect(decisions[0]?.decision).toEqual({ revision: review.revision, decision: 'reject' })
  expect(host.textContent).toContain('Rejected. Nothing was sent.')
  await close(root)
})

test('a second click while the first is on its way decides nothing more', async () => {
  const gate = Promise.withResolvers<unknown>()

  decide = () => gate.promise
  const { host, root } = await render()
  const approve = button(host, 'Approve and send')

  await act(async () => {
    approve.click()
    approve.click()
  })
  await settle()
  expect(decisions).toHaveLength(1)
  expect(host.textContent).toContain('Sending…')
  await act(async () => {
    gate.resolve({ approvalId: review.approvalId, status: 'sent' })
  })
  await settle()
  expect(decisions).toHaveLength(1)
  await close(root)
})

test('a field the server refuses keeps the edit open and names the field', async () => {
  decide = async () => {
    throw refusal('invalid_field', { field: 'subject', problem: 'too_long' })
  }
  const { host, root } = await render()

  await click(host, 'Edit')
  await type(host.querySelector('input') as HTMLInputElement, 'x'.repeat(300))
  await click(host, 'Edit and approve')
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    'Check the subject: one line, up to 200 characters.',
  )
  expect((host.querySelector('input') as HTMLInputElement).value).toBe('x'.repeat(300))
  expect(host.textContent).not.toContain('server text')
  await close(root)
})

test('a conflict says what happened in fixed words and hides the card', async () => {
  for (const [code, text] of [
    ['already_decided', 'This email was already decided in another window.'],
    ['revision_mismatch', 'This review changed. Check it again before deciding.'],
    ['stale', 'The account or the action changed. Nothing was sent. Ask for a new review.'],
    ['expired', 'This review expired. Nothing was sent. Ask for a new one.'],
  ] as const) {
    decisions = []
    decide = async () => {
      throw refusal(code)
    }
    const { host, root } = await render()

    await click(host, 'Approve and send')
    expect(host.textContent).toContain(text)
    expect(host.textContent).not.toContain('server text')
    await close(root)
  }
})

test('a lost answer hides the email until the server says what happened', async () => {
  decide = async () => {
    throw new TypeError('fetch failed')
  }
  readAnswer = async () => ({
    approvalId: review.approvalId,
    status: 'unknown',
    at: review.expiresAt,
    code: 'unknown',
  })
  const { host, root } = await render()

  await click(host, 'Approve and send')
  expect(reads).toContain(review.approvalId)
  expect(host.textContent).toContain(
    'Could not confirm the email was sent. Check Sent before trying again.',
  )
  expect(host.textContent).not.toContain('Approve and send')
  expect(decisions).toHaveLength(1)
  await close(root)
})

test('a lost answer for an email still waiting offers it again', async () => {
  decide = async () => {
    throw refusal('decision_unconfirmed')
  }
  const { host, root } = await render()

  await click(host, 'Approve and send')
  expect(host.textContent).toContain('Nothing was sent. You can decide again.')
  expect(button(host, 'Approve and send')).toBeTruthy()
  await close(root)
})

test('more emails waiting are counted, and another chat or account starts over', async () => {
  list = { version: 1, enabled: true, pending: [review, second], nextCursor: null, receipts: [] }
  decide = async () => {
    throw refusal('stale')
  }
  const { host, root, draw } = await render()

  expect(host.textContent).toContain('1 more email waiting')
  await click(host, 'Approve and send')
  expect(host.textContent).toContain('Second')
  await draw('s2', 'u1')
  expect(host.textContent).not.toContain('The account or the action changed')
  expect(host.textContent).toContain('<b>Weekly</b> report')
  await draw('s2', 'u2')
  expect(host.textContent).toContain('<b>Weekly</b> report')
  await close(root)
})

test('a server without the review shows nothing', async () => {
  list = null
  const { host, root } = await render()

  expect(host.textContent).toBe('')
  await close(root)
})

const receipt = (status: string, minutesAgo: number, approvalId = 'done-review') => ({
  approvalId,
  status,
  at: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  code: status,
})

test('reopened, the panel shows what became of a lost decision, from the receipts', async () => {
  list = {
    version: 1,
    enabled: true,
    pending: [],
    nextCursor: null,
    receipts: [receipt('unknown', 300)] as ReviewList['receipts'],
  }
  const first = await render()

  expect(first.host.textContent).toBe(
    'Could not confirm the email was sent. Check Sent before trying again.',
  )
  await close(first.root)
  const again = await render()

  expect(again.host.textContent).toContain('Could not confirm the email was sent.')
  await close(again.root)
})

test('each final state of a recent receipt reads in fixed words, next to the waiting email', async () => {
  for (const [status, text] of [
    ['sent', 'Email sent.'],
    ['rejected', 'Rejected. Nothing was sent.'],
    ['stale', 'The account or the action changed. Nothing was sent. Ask for a new review.'],
    ['expired', 'This review expired. Nothing was sent. Ask for a new one.'],
    ['failed_before_send', 'The account could not be checked. Nothing was sent.'],
    ['executing', 'Checking the result…'],
  ] as const) {
    list = {
      version: 1,
      enabled: true,
      pending: [review],
      nextCursor: null,
      receipts: [receipt(status, 5)] as ReviewList['receipts'],
    }
    const { host, root } = await render()

    expect(host.textContent).toContain(text)
    expect(host.textContent).toContain('Approve and send')
    await close(root)
  }
})

test('an old settled receipt is not shown again', async () => {
  list = {
    version: 1,
    enabled: true,
    pending: [],
    nextCursor: null,
    receipts: [receipt('sent', 120)] as ReviewList['receipts'],
  }
  const { host, root } = await render()

  expect(host.textContent).toBe('')
  await close(root)
})

test('more emails than one page say so', async () => {
  list = {
    version: 1,
    enabled: true,
    pending: [review, second, { ...second, approvalId: 'third-review' }],
    nextCursor: 'next-page',
    receipts: [],
  }
  const { host, root } = await render()

  expect(host.textContent).toContain('More than 2 emails waiting')
  expect(host.textContent).not.toContain('2 more emails waiting')
  await close(root)
})

test('the newest outcome is shown, whatever order the receipts come in', async () => {
  list = {
    version: 1,
    enabled: true,
    pending: [],
    nextCursor: null,
    receipts: [
      receipt('sent', 10, 'older'),
      receipt('unknown', 1, 'newer'),
    ] as ReviewList['receipts'],
  }
  const { host, root } = await render()

  expect(host.textContent).toBe(
    'Could not confirm the email was sent. Check Sent before trying again.',
  )
  await close(root)
})

test('shows provenanceStamp as an immutable footer outside the editable textarea (MEP-900)', async () => {
  const stamp = '---\nRequested by Bob (bob@acme.test) via Mexerica bot "bot:s1"'
  const stampedReview: PendingReview = { ...review, provenanceStamp: stamp }

  list = { version: 1, enabled: true, pending: [stampedReview], nextCursor: null, receipts: [] }
  const { host, root } = await render()
  const footer = host.querySelector('[data-testid="gmail-review-provenance"]')

  expect(footer?.textContent).toContain('Provenance footer (always appended)')
  expect(footer?.textContent).toContain(stamp)

  // Enter edit mode: textarea holds only the editable body; immutable provenance footer stays visible.
  await act(async () => {
    button(host, 'Edit')?.click()
  })
  const textarea = host.querySelector('textarea')

  expect(textarea?.value).toBe(review.body)
  expect(textarea?.value).not.toContain(stamp)
  expect(host.querySelector('[data-testid="gmail-review-provenance"]')?.textContent).toContain(
    stamp,
  )
  await close(root)
})

test('address and both sources stay visible through editing, without changing what the person approves', async () => {
  list!.pending = [{ ...review, recipientSource: { message: true, outside: 'file' } }]
  const { host, root } = await render()

  expect(host.querySelector('bdi[dir="ltr"]')?.textContent).toBe(review.to)
  expect(host.textContent).toContain('Your request · File')
  await click(host, 'Edit')
  expect(host.textContent).toContain('Your request · File')
  await type(host.querySelector('textarea')!, 'Updated')
  await click(host, 'Edit and approve')
  expect(decisions[0]?.decision).toEqual({
    decision: 'edit_allow',
    revision: review.revision,
    edit: { subject: review.subject, body: 'Updated' },
  })
  await close(root)
})

test('unknown and external addresses still require an explicit decision', async () => {
  for (const outside of [undefined, 'mail', 'page', 'service'] as const) {
    list!.pending = [{ ...review, recipientSource: { message: false, outside } }]
    const { host, root } = await render()
    const expected = outside
      ? { mail: 'Email', page: 'Web page', service: 'Connected service' }[outside]
      : 'Source unknown. Check the address.'

    expect(host.textContent).toContain('Address seen in' + expected)
    expect(decisions).toHaveLength(0)
    await close(root)
  }
})
