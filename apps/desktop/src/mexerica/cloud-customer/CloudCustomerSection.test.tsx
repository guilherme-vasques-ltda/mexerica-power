import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { atlasError } from '../../api/errors'

import type { ReactNode } from 'react'
import type {
  CloudCustomerAnswer,
  CloudCustomerOffer,
} from '../../../shared/mexerica/cloud-customer.ts'
import type { CloudCustomerTransport } from './cloud-customer'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let members: { id: string }[] = []

mock.module('../../api', () => ({
  api: {},
  decideErrorToast: () => ({ action: 'suppress', reason: 'unexpected_error' }),
}))
mock.module('../../hooks/useTeamMemberList', () => ({ useTeamMemberList: () => members }))

const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
const { CloudCustomerSection } = await import('./CloudCustomerSection')

async function mount(
  answer: CloudCustomerAnswer,
  transport?: Partial<CloudCustomerTransport>,
  isAdmin = true,
) {
  const base = makeTransport(answer, transport)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const container = document.createElement('div')
  const root = createRoot(container)

  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <CloudCustomerSection
          teamId="team"
          isAdmin={isAdmin}
          transport={base.transport}
          openExternal={base.openExternal}
          onOpenComputer={base.openComputer}
          onOpenSupport={base.openSupport}
        />
      </QueryClientProvider>,
    )
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  await act(async () => {
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

  return { container, base, unmount: async () => act(async () => root.unmount()) }
}

function makeTransport(
  baseAnswer: CloudCustomerAnswer,
  overrides: Partial<CloudCustomerTransport> = {},
) {
  const currentOffer = offerAnswer
  const read = mock(async (_teamId: string, selection?: { audience: string; people: number }) => {
    if (selection && baseAnswer.kind === 'offer' && currentOffer.kind === 'offer') {
      return {
        ...currentOffer,
        offer: {
          ...currentOffer.offer,
          audience: selection.audience as 'business',
          people: selection.people,
        },
      }
    }

    return baseAnswer
  })
  const reserve = mock(async () => ({
    purchase: { step: 'waiting_payment' as const, paymentUrl: 'https://pay.invalid' },
  }))
  const resume = mock(async () => ({
    purchase: { step: 'waiting_payment' as const, paymentUrl: 'https://pay.invalid' },
  }))
  const notifyMe = mock(async () => ({ subscribed: true }))
  const removeNotification = mock(async () => ({ subscribed: false }))
  const openExternal = mock(async (_url: string) => undefined)
  const openComputer = mock((_id: string) => undefined)
  const openSupport = mock(() => undefined)

  return {
    transport: {
      read: overrides.read ?? read,
      reserve: overrides.reserve ?? reserve,
      resume: overrides.resume ?? resume,
      notifyMe: overrides.notifyMe ?? notifyMe,
      removeNotification: overrides.removeNotification ?? removeNotification,
    } as CloudCustomerTransport,
    read,
    reserve,
    resume,
    notifyMe,
    removeNotification,
    openExternal,
    openComputer,
    openSupport,
  }
}

const offer: CloudCustomerOffer = {
  revision: 'reviewed-revision',
  currency: 'BRL',
  amountMinor: 12345,
  audience: 'business',
  people: 2,
  units: 2,
  maxPeople: 4,
}
const offerAnswer: Extract<CloudCustomerAnswer, { kind: 'offer' }> = { kind: 'offer', offer }
const button = (root: HTMLElement, label: string) =>
  [...root.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === label || item.getAttribute('aria-label') === label,
  )

test('an offer is rechecked at confirmation and opens only the returned payment URL', async () => {
  members = [{ id: 'a' }, { id: 'b' }]
  const view = await mount(offerAnswer)

  try {
    assert.ok(button(view.container, 'Buy'))
    assert.ok(view.container.textContent?.includes('Includes 2 computers.'))
    await act(async () => button(view.container, 'Buy')?.click())
    assert.equal(view.base.reserve.mock.calls.length, 1)
    assert.equal(view.base.openExternal.mock.calls[0]?.[0], 'https://pay.invalid')
  } finally {
    await view.unmount()
  }
})

test('members see the offer and who can buy, but never get a buy action', async () => {
  members = [{ id: 'a' }, { id: 'b' }]
  const view = await mount(offerAnswer, undefined, false)

  try {
    assert.ok(view.container.textContent?.includes('Audience'))
    assert.ok(
      view.container.textContent?.includes(
        'Only administrators can change the plan or add a person.',
      ),
    )
    assert.equal(button(view.container, 'Buy'), undefined)
  } finally {
    await view.unmount()
  }
})

test('the business people stepper stops at maxPeople and does not offer too few seats', async () => {
  members = Array.from({ length: 4 }, (_, id) => ({ id: String(id) }))
  const answer = { kind: 'offer', offer: { ...offer, people: 4, maxPeople: 4 } } as const
  const view = await mount(answer)

  try {
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    assert.equal(button(view.container, 'Increase people')?.disabled, true)
    assert.equal(button(view.container, 'Decrease people')?.disabled, true)
  } finally {
    await view.unmount()
  }
})

test('the last machine sold during confirmation becomes a reversible notification request', async () => {
  members = []
  let reads = 0
  const view = await mount(offerAnswer, {
    read: async (_teamId, selection) => {
      reads++

      return selection && reads > 1 ? { kind: 'unavailable', reason: 'stock' } : offerAnswer
    },
  })

  try {
    await act(async () => button(view.container, 'Buy')?.click())
    assert.equal(view.base.reserve.mock.calls.length, 0)
    assert.ok(button(view.container, 'Notify me'))
    await act(async () => button(view.container, 'Notify me')?.click())
    assert.equal(view.base.notifyMe.mock.calls.length, 1)
    await act(async () => button(view.container, 'Remove')?.click())
    assert.equal(view.base.removeNotification.mock.calls.length, 1)
  } finally {
    await view.unmount()
  }
})

test('notifyMe from the server is active and can be removed', async () => {
  members = []
  const view = await mount({ kind: 'unavailable', reason: 'stock', notifyMe: true })

  try {
    assert.ok(view.container.textContent?.includes('Notifications'))
    assert.ok(button(view.container, 'Remove'))
    assert.equal(button(view.container, 'Notify me'), undefined)
  } finally {
    await view.unmount()
  }
})

test('quote_changed shows the new amount and waits for another confirmation', async () => {
  members = [{ id: 'a' }, { id: 'b' }]
  let selectionReads = 0
  let reserves = 0
  const updatedOffer = { ...offer, revision: 'new-revision', amountMinor: 9876 }
  const view = await mount(offerAnswer, {
    read: async (_teamId, selection) => {
      if (!selection) return offerAnswer
      selectionReads++

      return selectionReads > 2 ? { kind: 'offer', offer: updatedOffer } : offerAnswer
    },
    reserve: async () => {
      reserves++
      throw atlasError({ code: 'quote_changed', message: 'quote changed' })
    },
  })

  try {
    await act(async () => button(view.container, 'Buy')?.click())
    assert.equal(reserves, 1)
    assert.ok(
      view.container.textContent?.includes(
        'The offer changed. Review the new amount before buying.',
      ),
    )
    assert.ok(view.container.textContent?.includes('98.76'))
  } finally {
    await view.unmount()
  }
})

test('seats_below_members tells the administrator the team size', async () => {
  members = Array.from({ length: 4 }, (_, id) => ({ id: String(id) }))
  const view = await mount(
    { kind: 'offer', offer: { ...offer, people: 2 } },
    {
      reserve: async () => {
        throw atlasError({ code: 'seats_below_members', message: 'seats below members' })
      },
    },
  )

  try {
    await act(async () => button(view.container, 'Buy')?.click())
    assert.ok(view.container.textContent?.includes('4 people'))
  } finally {
    await view.unmount()
  }
})

test('renewal, support, connecting, and ended states follow the server fields', async () => {
  const cases: { answer: CloudCustomerAnswer; contains: string; excludes?: string }[] = [
    { answer: { kind: 'subscription', status: 'awaitingPayment' }, contains: 'Awaiting payment' },
    {
      answer: { kind: 'subscription', status: 'confirmingPayment' },
      contains: 'Confirming payment',
    },
    { answer: { kind: 'subscription', status: 'preparing' }, contains: 'Preparing' },
    {
      answer: { kind: 'subscription', status: 'ending', periodEnd: '2099-06-01T12:00:00.000Z' },
      contains: 'Ends on',
    },
    { answer: { kind: 'subscription', status: 'active' }, contains: 'Ready', excludes: 'Audience' },
    {
      answer: {
        kind: 'subscription',
        status: 'renewalDue',
        graceUntil: '2099-06-04T12:00:00.000Z',
      },
      contains: 'works until',
    },
    {
      answer: { kind: 'subscription', status: 'renewalDue', suspended: true },
      contains: 'waiting for payment',
      excludes: '2099',
    },
    { answer: { kind: 'subscription', status: 'renewalDue' }, contains: 'Payment due' },
    {
      answer: {
        kind: 'subscription',
        status: 'blocked',
        purchase: { step: 'needs_support' },
        refund: { status: 'requested', at: '2099-06-01T12:00:00.000Z' },
      },
      contains: 'Refund in progress',
      excludes: 'Needs support',
    },
    {
      answer: { kind: 'subscription', status: 'active', purchase: { step: 'preparing' } },
      contains: 'Connecting',
      excludes: 'Preparing',
    },
    {
      answer: { kind: 'subscription', status: 'ended', keepUntil: '2099-06-16T12:00:00.000Z' },
      contains: 'Data kept until',
      excludes: 'Resume',
    },
  ]

  for (const entry of cases) {
    const view = await mount(entry.answer)

    try {
      assert.ok(view.container.textContent?.includes(entry.contains), entry.contains)
      if (entry.excludes) assert.equal(view.container.textContent?.includes(entry.excludes), false)
    } finally {
      await view.unmount()
    }
  }

  const refunded: CloudCustomerAnswer = {
    kind: 'offer',
    offer,
    refund: { status: 'refunded', at: '2099-06-01T12:00:00.000Z' },
  }
  const refundedView = await mount(refunded, { read: async () => refunded })

  try {
    assert.ok(refundedView.container.textContent?.includes('Refunded'))
    assert.ok(button(refundedView.container, 'Buy'))
  } finally {
    await refundedView.unmount()
  }
})

test('resume opens payment only with resumeOffer and no payment link is invented', async () => {
  members = []
  const ended: CloudCustomerAnswer = {
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: offer,
  }
  const view = await mount(ended)

  try {
    await act(async () => button(view.container, 'Resume')?.click())
    assert.equal(view.base.resume.mock.calls.length, 1)
    assert.deepEqual(Object.keys(view.base.resume.mock.calls[0]?.[1] ?? {}).sort(), [
      'amountMinor',
      'attemptKey',
      'currency',
      'returnTo',
      'revision',
      'units',
    ])
    assert.equal(view.base.openExternal.mock.calls[0]?.[0], 'https://pay.invalid')
  } finally {
    await view.unmount()
  }

  const waiting = await mount({
    kind: 'subscription',
    status: 'awaitingPayment',
    purchase: { step: 'waiting_payment' },
  })

  try {
    assert.equal(button(waiting.container, 'Open'), undefined)
  } finally {
    await waiting.unmount()
  }

  const secondPurchase = await mount({
    kind: 'offer',
    offer,
    purchase: { step: 'waiting_payment' },
  })

  try {
    assert.equal(button(secondPurchase.container, 'Buy'), undefined)
  } finally {
    await secondPurchase.unmount()
  }

  const noOffer = await mount({
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
  })

  try {
    assert.equal(button(noOffer.container, 'Resume'), undefined)
  } finally {
    await noOffer.unmount()
  }
})

test('resume quote changes require another click and payment page timeout reuses its key', async () => {
  members = []
  const initial: CloudCustomerAnswer = {
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: offer,
  }
  const updated: CloudCustomerAnswer = {
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: { ...offer, revision: 'new-revision', amountMinor: 9876 },
  }
  let reads = 0
  const attempts: string[] = []
  let quoteChangeCalls = 0
  const changed = await mount(initial, {
    read: async () => (++reads > 2 ? updated : initial),
    resume: async () => {
      quoteChangeCalls++
      throw atlasError({ code: 'quote_changed', message: 'quote changed' })
    },
  })

  try {
    await act(async () => button(changed.container, 'Resume')?.click())
    assert.ok(
      changed.container.textContent?.includes(
        'The offer changed. Review the new amount before buying.',
      ),
    )
    assert.ok(changed.container.textContent?.includes('98.76'))
    assert.equal(quoteChangeCalls, 1)
  } finally {
    await changed.unmount()
  }

  let resumed = 0
  const retry = await mount(initial, {
    resume: async (_teamId, request) => {
      attempts.push(request.attemptKey)
      if (resumed++ === 0)
        throw atlasError({ code: 'payment_page_timeout', message: 'payment page timeout' })

      return { purchase: { step: 'waiting_payment', paymentUrl: 'https://pay.invalid' } }
    },
  })

  try {
    await act(async () => button(retry.container, 'Resume')?.click())
    await act(async () => button(retry.container, 'Resume')?.click())
    assert.equal(attempts.length, 2)
    assert.equal(attempts[0], attempts[1])
  } finally {
    await retry.unmount()
  }
})

test('resume error codes close, refresh, or redirect the action as specified', async () => {
  const initial: CloudCustomerAnswer = {
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: offer,
  }
  const cases: { code: string; updated: CloudCustomerAnswer; expected: string; button?: string }[] =
    [
      {
        code: 'offer_unavailable',
        updated: { kind: 'subscription', status: 'ended', keepUntil: '2099-06-16T12:00:00.000Z' },
        expected: 'Data kept until',
      },
      {
        code: 'resume_in_progress',
        updated: {
          kind: 'subscription',
          status: 'awaitingPayment',
          purchase: { step: 'waiting_payment' },
        },
        expected: 'Awaiting payment',
      },
      {
        code: 'payment_confirming',
        updated: {
          kind: 'subscription',
          status: 'confirmingPayment',
          purchase: { step: 'confirming' },
        },
        expected: 'Confirming payment',
      },
      {
        code: 'resume_closed',
        updated: { kind: 'subscription', status: 'ended', keepUntil: '2099-06-16T12:00:00.000Z' },
        expected: 'Data kept until',
      },
      {
        code: 'needs_support',
        updated: initial,
        expected: 'Needs support',
        button: 'Support',
      },
    ]

  for (const entry of cases) {
    let reads = 0
    const view = await mount(initial, {
      read: async () => (++reads > 2 ? entry.updated : initial),
      resume: async () => {
        throw atlasError({ code: entry.code, message: entry.code })
      },
    })

    try {
      await act(async () => {
        button(view.container, 'Resume')?.click()
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
      assert.ok(view.container.textContent?.includes(entry.expected), entry.code)
      assert.equal(Boolean(button(view.container, 'Resume')), false, entry.code)
      if (entry.button) {
        const support = button(view.container, entry.button)

        assert.ok(support)
        await act(async () => support?.click())
        assert.equal(view.base.openSupport.mock.calls.length, 1)
      }
    } finally {
      await view.unmount()
    }
  }
})

test('expired or conflicting resume attempts start with a new key', async () => {
  const initial: CloudCustomerAnswer = {
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: offer,
  }

  for (const code of ['attempt_expired', 'attempt_conflict']) {
    const attempts: string[] = []
    let calls = 0
    const view = await mount(initial, {
      resume: async (_teamId, request) => {
        attempts.push(request.attemptKey)
        if (calls++ === 0) throw atlasError({ code, message: code })

        return { purchase: { step: 'waiting_payment' } }
      },
    })

    try {
      await act(async () => button(view.container, 'Resume')?.click())
      await act(async () => button(view.container, 'Resume')?.click())
      assert.equal(attempts.length, 2)
      assert.notEqual(attempts[0], attempts[1])
    } finally {
      await view.unmount()
    }
  }
})

test('ready has no open action without computer access and opens each permitted device', async () => {
  const noAccess = await mount({ kind: 'subscription', status: 'active' })

  try {
    assert.equal(button(noAccess.container, 'Open computer'), undefined)
  } finally {
    await noAccess.unmount()
  }

  const access = await mount({
    kind: 'subscription',
    status: 'active',
    computers: [{ deviceId: 'device-1' }, { deviceId: 'device-2' }],
  })

  try {
    await act(async () => button(access.container, 'Open computer 2')?.click())
    assert.equal(access.base.openComputer.mock.calls[0]?.[0], 'device-2')
  } finally {
    await access.unmount()
  }
})

test('older hidden answers and offline reads stay distinct', async () => {
  const hidden = await mount({ kind: 'hidden' })

  try {
    assert.equal(hidden.container.querySelector('[aria-label="Mexerica Cloud"]'), null)
  } finally {
    await hidden.unmount()
  }
  const offline = await mount(
    { kind: 'hidden' },
    {
      read: async () => {
        throw new Error('offline')
      },
    },
  )

  try {
    assert.ok(offline.container.textContent?.includes('Couldn’t load your plan.'))
  } finally {
    await offline.unmount()
  }
})

test('a team with more people can buy, and a refused audience keeps the plan choice', async () => {
  members = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  const legacy: CloudCustomerAnswer = {
    kind: 'offer',
    offer: { revision: 'reviewed-revision', currency: 'BRL', amountMinor: 1 },
  }
  const view = await mount(legacy, {
    read: async (_teamId, selection) => {
      if (!selection) return legacy
      if (selection.people < members.length)
        throw atlasError({ code: 'seats_below_members', message: 'seats below members' })

      return { kind: 'offer', offer: { ...offer, people: selection.people } }
    },
  })
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

  try {
    await act(settle)
    assert.equal(button(view.container, 'Buy')?.disabled, false)
    await act(async () => {
      button(view.container, 'Personal')?.click()
      await settle()
    })
    assert.equal(button(view.container, 'Buy')?.disabled, true)
    assert.ok(view.container.textContent?.includes('3 people; this offer supports up to 1.'))
    assert.ok(!view.container.textContent?.includes('Couldn’t load your plan.'))
    await act(async () => {
      button(view.container, 'Business')?.click()
      await settle()
    })
    await act(async () => button(view.container, 'Buy')?.click())
    assert.equal(view.base.reserve.mock.calls.length, 1)
  } finally {
    await view.unmount()
  }
})

test('the resume action comes back when the server still offers it', async () => {
  members = []
  const view = await mount(
    {
      kind: 'subscription',
      status: 'ended',
      keepUntil: '2099-06-16T12:00:00.000Z',
      resumeOffer: offer,
    },
    {
      resume: async () => {
        throw atlasError({ code: 'resume_in_progress', message: 'in progress' })
      },
    },
  )

  try {
    await act(async () => button(view.container, 'Resume')?.click())
    assert.equal(button(view.container, 'Resume')?.disabled, false)
  } finally {
    await view.unmount()
  }
})

test('two clicks in a row open one payment page', async () => {
  members = [{ id: 'a' }, { id: 'b' }]
  const buying = await mount(offerAnswer)

  try {
    await act(async () => {
      button(buying.container, 'Buy')?.click()
      button(buying.container, 'Buy')?.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    assert.equal(buying.base.reserve.mock.calls.length, 1)
    assert.equal(buying.base.openExternal.mock.calls.length, 1)
  } finally {
    await buying.unmount()
  }
  const resuming = await mount({
    kind: 'subscription',
    status: 'ended',
    keepUntil: '2099-06-16T12:00:00.000Z',
    resumeOffer: offer,
  })

  try {
    await act(async () => {
      button(resuming.container, 'Resume')?.click()
      button(resuming.container, 'Resume')?.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    assert.equal(resuming.base.resume.mock.calls.length, 1)
    assert.equal(resuming.base.openExternal.mock.calls.length, 1)
  } finally {
    await resuming.unmount()
  }
})

test('the monthly amount is never shown as the yearly one while that offer loads', async () => {
  members = [{ id: 'a' }, { id: 'b' }]
  const view = await mount(offerAnswer, {
    read: (_teamId, selection) =>
      selection?.interval === 'year' ? new Promise(() => undefined) : Promise.resolve(offerAnswer),
  })

  try {
    assert.ok(view.container.textContent?.includes('123.45'))
    await act(async () => {
      button(view.container, 'Yearly')?.click()
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    assert.ok(!view.container.textContent?.includes('123.45'))
    assert.equal(button(view.container, 'Buy')?.disabled, true)
  } finally {
    await view.unmount()
  }
})

test('a refund of an older purchase does not hide the computer in use', async () => {
  const view = await mount({
    kind: 'subscription',
    status: 'active',
    computers: [{ deviceId: 'device-1' }],
    refund: { status: 'requested', at: '2099-06-01T12:00:00.000Z' },
  })

  try {
    assert.ok(view.container.textContent?.includes('Ready'))
    assert.ok(view.container.textContent?.includes('Refund in progress'))
    assert.ok(button(view.container, 'Open computer'))
  } finally {
    await view.unmount()
  }
})
