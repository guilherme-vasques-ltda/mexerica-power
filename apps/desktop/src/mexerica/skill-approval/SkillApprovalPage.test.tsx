import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SkillApprovalQueue } from './contract'

const calls: { name: string; args: unknown[] }[] = []

mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))

mock.module('../../components/ui/alert-dialog', () => ({
  AppAlertDialog: (props: {
    open: boolean
    description: string
    confirmLabel: string
    onConfirm: () => Promise<void>
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          props.description,
          createElement('button', { onClick: () => void props.onConfirm() }, 'Confirm decline'),
        )
      : null,
}))

let decideError: unknown = null
const windowApi = {
  mexericaSkillApprovalPolicy: async (...args: unknown[]) => {
    calls.push({ name: 'policy', args })
  },
  mexericaSkillApprovalDecide: async (...args: unknown[]) => {
    calls.push({ name: 'decide', args })
    if (decideError) throw decideError
  },
}

const queue = (extra: Partial<SkillApprovalQueue> = {}): SkillApprovalQueue => ({
  policy: 'require_approval',
  canDecide: true,
  pending: [
    {
      name: 'planilhas',
      kind: 'new',
      requestedBy: 'u1',
      byBot: false,
      requestedAt: '2026-12-19T10:00:00.000Z',
      files: [{ key: 'skills/planilhas/SKILL.md', size: 10 }],
      changes: [],
      revision: 'r1',
    },
  ],
  ...extra,
})

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

const wait = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms))

async function render(state: {
  data: SkillApprovalQueue | null
  failed?: boolean
  initial?: { name: string; revision: string }
}) {
  const { SkillApprovalPage } = await import('./SkillApprovalPage')
  const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query')
  const client = new QueryClient()
  const invalidated: unknown[] = []
  const invalidate = client.invalidateQueries.bind(client)

  client.invalidateQueries = ((filters: unknown) => {
    invalidated.push(filters)

    return invalidate(filters as never)
  }) as typeof client.invalidateQueries
  calls.length = 0
  const seen = { retried: 0, viewed: [] as string[], changed: 0 }
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(SkillApprovalPage, {
          teamId: 'team',
          offered: ['allow', 'require_approval', 'block'],
          initial: state.initial,
          queue: {
            data: state.data,
            failed: state.failed ?? false,
            retry: () => seen.retried++,
          },
          members: [{ id: 'u1', name: 'Ana', username: 'ana', role: 'ADMINISTRATOR' }] as never,
          onClose: () => {},
          onChanged: () => seen.changed++,
          onView: (name: string) => seen.viewed.push(name),
        }),
      ),
    ),
  )
  await act(() => wait())
  const text = () => dom.document.body.textContent ?? ''
  const button = (label: string) =>
    [...dom.document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
  const click = async (element: unknown) => {
    assert.ok(element, 'element to click')
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }

  return {
    dom,
    text,
    button,
    click,
    seen,
    invalidated,
    unmount: () => act(() => root.unmount()),
  }
}

test('while the queue loads, the page shows its shape and no choices yet', async () => {
  const view = await render({ data: null })

  assert.ok(view.dom.document.querySelector('[aria-busy="true"]'))
  assert.ok(view.text().includes('Approval of team skills'))
  assert.ok(!view.text().includes('Waiting for approval'))
  await view.unmount()
})

test('a queue that could not be read says so and offers Try again', async () => {
  const view = await render({ data: null, failed: true })

  assert.ok(view.text().includes('The waiting skills could not be loaded.'))
  assert.equal(view.dom.document.querySelector('[aria-busy="true"]'), null)
  await view.click(view.button('Try again'))
  assert.equal(view.seen.retried, 1)
  await view.unmount()
})

test('an empty queue says no skill is waiting', async () => {
  const view = await render({ data: queue({ pending: [] }) })

  assert.ok(view.text().includes('No skills are waiting.'))
  assert.equal(view.button('Approve'), undefined)
  await view.unmount()
})

test('a member sees the policy and the waiting skill but cannot decide', async () => {
  const view = await render({ data: queue({ canDecide: false }) })

  assert.ok(view.text().includes('Only an administrator can change this or approve skills.'))
  assert.ok(view.text().includes('An administrator decides.'))
  assert.equal(view.button('Approve'), undefined)
  assert.equal(view.button('Decline'), undefined)
  await view.click(view.button('View the skill'))
  assert.deepEqual(view.seen.viewed, ['planilhas'])
  await view.unmount()
})

test('approving sends the reviewed revision and refreshes the list', async () => {
  decideError = null
  const view = await render({ data: queue() })

  await view.click(view.button('Approve'))
  assert.deepEqual(calls.find((call) => call.name === 'decide')?.args, [
    'team',
    'approve',
    'planilhas',
    'r1',
  ])
  assert.equal(view.seen.changed, 1)
  await view.unmount()
})

test('a failed approval reads the queue again, so the next try sees the new version', async () => {
  decideError = new Error('skill_changed_since_review')
  const view = await render({ data: queue() })

  await view.click(view.button('Approve'))
  assert.ok(calls.some((call) => call.name === 'apiError'))
  assert.equal(view.seen.changed, 0)
  assert.equal(view.invalidated.length, 1)
  decideError = null
  await view.unmount()
})

const heldChange = (): SkillApprovalQueue =>
  queue({
    pending: [
      {
        name: 'planilhas',
        kind: 'edit',
        requestedBy: 'u1',
        byBot: false,
        requestedAt: '2026-12-19T10:00:00.000Z',
        files: [{ key: 'skills/planilhas/SKILL.md', size: 12 }],
        changes: [
          { key: 'skills/planilhas/SKILL.md', change: 'changed' },
          { key: 'skills/planilhas/old.md', change: 'removed' },
        ],
        revision: 'r2',
      },
    ],
  })

test('a held change shows as a new version with the files it changes', async () => {
  const view = await render({ data: heldChange() })

  assert.ok(view.text().includes('New version'))
  assert.ok(view.text().includes('Changed by Ana'))
  assert.ok(view.text().includes('SKILL.md'))
  assert.ok(view.text().includes('Changed'))
  assert.ok(view.text().includes('old.md'))
  assert.ok(view.text().includes('Removed'))
  await view.unmount()
})

test('approving a new version says the new version was approved', async () => {
  decideError = null
  const view = await render({ data: heldChange() })

  await view.click(view.button('Approve'))
  assert.deepEqual(calls.find((call) => call.name === 'decide')?.args, [
    'team',
    'approve',
    'planilhas',
    'r2',
  ])
  assert.deepEqual(calls.find((call) => call.name === 'success')?.args, [
    'New version of planilhas approved',
  ])
  await view.unmount()
})

test('declining a new version says the approved one keeps working', async () => {
  decideError = null
  const view = await render({ data: heldChange() })

  await view.click(view.button('Decline'))
  assert.ok(
    view.text().includes('The new version is discarded. The approved version keeps working.'),
  )
  await view.click(view.button('Confirm decline'))
  assert.deepEqual(calls.find((call) => call.name === 'decide')?.args, [
    'team',
    'decline',
    'planilhas',
    'r2',
  ])
  assert.deepEqual(calls.find((call) => call.name === 'success')?.args, [
    'New version of planilhas declined',
  ])
  await view.unmount()
})

test('a version that changed since it was compared in a conversation says so', async () => {
  const view = await render({ data: queue(), initial: { name: 'planilhas', revision: 'r0' } })

  assert.ok(view.text().includes('This changed since you opened it.'))
  await view.unmount()
})
