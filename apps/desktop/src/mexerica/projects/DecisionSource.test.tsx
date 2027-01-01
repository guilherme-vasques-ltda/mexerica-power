import assert from 'node:assert/strict'

import { notifyManager } from '@tanstack/react-query'
import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DecisionRequest, DecisionRevision } from '../../../shared/mexerica/project-decisions'
import type { ProjectOperation } from './contract'
import type { ReactNode } from 'react'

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
notifyManager.setScheduler(queueMicrotask)

const scope = { teamId: 'team', userId: 'ana', projectId: '00000000-0000-4000-8000-000000000011' }
const id = '00000000-0000-4000-8000-000000000012'
const project = {
  id: scope.projectId,
  name: 'Example',
  audience: { visibility: 'members', members: ['ana', 'bia'] },
}
const before: DecisionRevision = {
  version: 1,
  text: 'Campaign · Brazil',
  authorId: 'ana',
  reason: 'Agreed in planning',
  changedAt: '2027-01-01T14:00:00Z',
  decision: {
    subject: 'Campaign',
    conditions: [
      { key: 'audience', label: 'Audience', kind: 'text', value: 'Brazil' },
      { key: 'budget', label: 'Budget', kind: 'text', value: 'R$ 300' },
      {
        key: 'deadline',
        label: 'Deadline',
        kind: 'deadline',
        value: { kind: 'date', date: '2027-01-15' },
      },
    ],
  },
}
let current = before
let allowed = true
let offline = false
let checkedVersion = 2
const calls: DecisionRequest[] = []
const history: DecisionRevision[] = []
const ok = (value: unknown) => ({ ok: true, value })

Object.assign(dom, {
  api: {
    mexericaProjects: async (_team: string, request: ProjectOperation) => {
      if (request.kind === 'capabilities')
        return ok({
          projects: 1,
          projectDecisions: 1,
          projectDecisionWrites: 1,
          decisionDeliveryChecks: 1,
          deliverables: 1,
        })
      if (request.kind === 'readDeliveryCheck')
        return allowed
          ? ok({
              checkId: id,
              canManage: true,
              version: checkedVersion,
              status: 'divergent',
              expected: '2027-02-05T21:00:00.000Z',
              expectedTimeZone: 'America/Sao_Paulo',
              checkedAt: '2027-02-04T00:00:00Z',
              items: [
                {
                  id,
                  title: 'Draft page',
                  revision: 1,
                  status: 'divergent',
                  value: '2027-02-05T20:00:00-03:00',
                  line: 4,
                },
                null,
              ],
            })
          : { ok: false, status: 404, message: 'Not found' }
      if (request.kind === 'list') return ok({ projects: [{ ...project, canEdit: true }] })
      if (request.kind === 'decisions') return ok({ items: [{ id, current }] })
      if (request.kind === 'decision') {
        calls.push(request)
        if (offline) throw new Error('fetch failed')

        return allowed
          ? ok({
              project,
              current,
              id,
              canEdit: true,
              ...(request.history ? { history } : {}),
            })
          : { ok: false, status: 404, code: 'project_not_found', message: 'Unavailable' }
      }
      if (request.kind !== 'decisionConfirm' && request.kind !== 'decisionPreview') return ok({})
      calls.push(request)
      if (!allowed)
        return { ok: false, status: 404, code: 'project_not_found', message: 'Unavailable' }
      const { proposal } = request
      const next =
        proposal.action === 'restore'
          ? before.decision!
          : {
              ...current.decision!,
              conditions: current.decision!.conditions.flatMap((field) => {
                const changed = proposal.conditions.find(
                  (op) => (op.action === 'set' ? op.condition.key : op.key) === field.key,
                )

                return changed?.action === 'remove'
                  ? []
                  : [changed?.action === 'set' ? changed.condition : field]
              }),
            }

      if (request.kind === 'decisionPreview')
        return ok({
          status: 'preview',
          id,
          project,
          before: current,
          next,
          omitted: ['deadline', 'budget'],
          reason: proposal.reason,
          receipt: 'issued by server',
        })
      history.unshift(current)
      current = {
        ...current,
        version: current.version + 1,
        text: next.subject,
        decision: next,
        reason: proposal.reason,
      }

      return ok({ status: 'saved', id, project, current })
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: scope.userId }) }))
mock.module('../../lib/bindingAccess', () => ({
  useTeamMembers: () => [
    { id: 'ana', name: 'Ana' },
    { id: 'bia', name: 'Bia' },
  ],
}))
mock.module('../../components/ui/toast', () => ({ toast: { info: () => {}, apiError: () => {} } }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { DecisionSource } = await import('./DecisionSource')
const { DecisionExplorer } = await import('./DecisionExplorer')
const { claimUnsavedText } = await import('../unsaved-text/kept')
const body = dom.document.body
let root: ReturnType<typeof createRoot>

async function mount(page: ReactNode) {
  const node = dom.document.createElement('div')

  body.append(node)
  root = createRoot(node as unknown as HTMLElement)
  await act(async () => root.render(page))
  await tick()
}
const render = (version?: number) =>
  mount(<DecisionSource scope={scope} decisionId={id} version={version} />)
const tick = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 25))
  })

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  history.length = 0
  calls.length = 0
  current = before
  allowed = true
  offline = false
  checkedVersion = 2
})
async function click(name: string) {
  const button = [...body.querySelectorAll('button')].find(
    (item) => item.textContent?.trim() === name,
  )

  assert.ok(button, `Missing ${name} in ${body.textContent}`)
  await act(async () => button.click())
  await tick()
}
async function fill(name: string, value: string) {
  const input = [...body.querySelectorAll('label')]
    .find((item) => item.textContent?.trim() === name)
    ?.querySelector('input')
  const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(input && set)
  await act(async () => {
    set.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
}

test('a human previews and confirms a changed condition, then restores a version through a second preview', async () => {
  await render()
  assert.doesNotMatch(body.textContent ?? '', /Check deliverables/)
  await click('Edit decision')
  await fill('Audience', 'South')
  await fill('Reason', 'New delivery area')
  await click('Preview')
  assert.ok(body.textContent?.includes('R$ 300'))
  assert.ok(body.textContent?.includes('Jan 15, 2027'))
  assert.ok(!calls.some((op) => op.kind === 'decisionConfirm'))
  assert.equal(current.version, 1)

  await click('Confirm decision')
  assert.equal(current.version, 2)
  assert.equal(current.decision?.conditions[0]?.value, 'South')
  assert.ok(calls.some((op) => op.kind === 'decisionConfirm' && op.receipt === 'issued by server'))

  await click('History')
  await click('Restore version')
  await fill('Reason', 'Return to original')
  await click('Preview')
  assert.equal(current.version, 2)
  assert.ok(
    calls.some(
      (op) =>
        op.kind === 'decisionPreview' &&
        op.proposal.action === 'restore' &&
        op.proposal.restoreVersion === 1,
    ),
  )
  await click('Confirm decision')
  assert.equal(current.version, 3)
  assert.equal(current.decision?.conditions[0]?.value, 'Brazil')
})

test('a card only shows the current decision, and a failed refresh hides its content', async () => {
  current = { ...before, version: 2 }
  await render(1)
  assert.ok(body.textContent?.includes('This decision was replaced.'))
  assert.ok(!body.textContent?.includes('R$ 300'))
  await click('View current decision')
  assert.ok(body.textContent?.includes('R$ 300'))

  allowed = false
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await tick()
  assert.ok(body.textContent?.includes('This decision is unavailable.'))
  assert.ok(!body.textContent?.includes('R$ 300'))
})

test('coming back to the window keeps the open editor, what was typed and what it started from', async () => {
  const written = (summary: string) => ({ ...before.decision!, summary })

  current = { ...before, decision: written('Written by Ana') }
  await render()
  await click('Edit decision')
  await fill('Audience', 'South')
  await fill('Reason', 'New delivery area')
  current = { ...before, version: 2, decision: written('Written by Bia') }
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await tick()
  await click('Preview')
  const preview = calls.findLast((op) => op.kind === 'decisionPreview')

  assert.ok(preview?.kind === 'decisionPreview' && preview.proposal.action === 'edit')
  assert.equal(preview.proposal.reason, 'New delivery area')
  assert.equal(preview.proposal.conditions[0]?.action, 'set')
  // Sending Ana's untouched summary back would undo what Bia wrote.
  assert.equal(preview.proposal.summary, undefined)
})

test('a decision half edited is back after the app closes, over the version it started from', async () => {
  const typed = (name: string) =>
    [...body.querySelectorAll('label')]
      .find((item) => item.textContent?.trim() === name)
      ?.querySelector('input')?.value
  const reopen = async () => {
    await act(async () => root.unmount())
    queryClient.clear()
    await render()
    await click('Edit decision')
  }

  claimUnsavedText('ana')
  await render()
  await click('Edit decision')
  await fill('Audience', 'South')
  await fill('Reason', 'New delivery area')
  current = { ...before, version: 2 }
  await reopen()
  assert.equal(typed('Audience'), 'South')
  assert.equal(typed('Reason'), 'New delivery area')
  assert.match(body.textContent ?? '', /This decision was replaced\./)
  await click('Preview')
  await click('Confirm decision')
  await reopen()
  assert.equal(typed('Reason'), '')
  dom.localStorage.clear()
})

test('a card keeps its open editor and says so when someone else changes the decision', async () => {
  await render(1)
  await click('Edit decision')
  await fill('Reason', 'New delivery area')
  assert.doesNotMatch(body.textContent ?? '', /This decision was replaced/)
  current = { ...before, version: 2 }
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await tick()
  assert.match(body.textContent ?? '', /This decision was replaced/)
  await click('Preview')
  assert.ok(
    calls.some((op) => op.kind === 'decisionPreview' && op.proposal.reason === 'New delivery area'),
  )
})

test('a decision picked from the list keeps its editor while the list is read again', async () => {
  await mount(
    <DecisionExplorer
      teamId={scope.teamId}
      userId={scope.userId}
      initialProject={scope.projectId}
      fixedProject
    />,
  )
  const picker = body.querySelector<HTMLButtonElement>('[aria-label="Decision"]')!

  await act(async () => picker.click())
  await tick()
  const option = [...body.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (item) => item.textContent === 'Campaign',
  )

  assert.ok(option)
  await act(async () => option.click())
  await tick()
  await click('Edit decision')
  await fill('Reason', 'New delivery area')
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await tick()
  await click('Preview')
  assert.ok(
    calls.some((op) => op.kind === 'decisionPreview' && op.proposal.reason === 'New delivery area'),
  )
})

test('coming back without a connection keeps what was typed', async () => {
  await render()
  await click('Edit decision')
  await fill('Reason', 'New delivery area')
  offline = true
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 1_200)))
  const reason = [...body.querySelectorAll('label')]
    .find((item) => item.textContent?.trim() === 'Reason')
    ?.querySelector('input')

  assert.equal(reason?.value, 'New delivery area')
})

test('losing access while editing closes the editor and hides the decision', async () => {
  await render()
  await click('Edit decision')
  await fill('Reason', 'New delivery area')
  allowed = false
  await act(async () => {
    await queryClient.invalidateQueries()
  })
  await tick()
  assert.ok(body.textContent?.includes('This decision is unavailable.'))
  assert.ok(!body.textContent?.includes('Campaign'))
})

test('revocation at confirmation closes the stale preview and refreshes the live card', async () => {
  await render()
  await click('Edit decision')
  await fill('Audience', 'South')
  await fill('Reason', 'New delivery area')
  await click('Preview')
  allowed = false
  await click('Confirm decision')
  assert.equal(current.version, 1)
  assert.ok(body.textContent?.includes('This decision is unavailable.'))
  assert.ok(!body.textContent?.includes('R$ 300'))
})

function timedDecision(): DecisionRevision {
  return {
    ...before,
    version: 2,
    decision: {
      subject: 'Campaign',
      conditions: [
        {
          kind: 'deadline',
          key: 'deadline',
          label: 'Deadline',
          value: {
            kind: 'instant',
            instant: '2027-02-05T21:00:00.000Z',
            timeZone: 'America/Sao_Paulo',
          },
        },
      ],
    },
  }
}

test('only a current timed decision can check its two drafts, and lost access retires evidence', async () => {
  current = timedDecision()
  await render(1)
  assert.doesNotMatch(body.textContent ?? '', /Check deliverables/)
  await click('View current decision')
  await click('Check deliverables')
  assert.match(body.textContent ?? '', /Different deadline/)
  assert.match(body.textContent ?? '', /Draft page/)
  assert.match(body.textContent ?? '', /Not verified/)
  assert.doesNotMatch(body.textContent ?? '', /T21:00:00/)
  assert.match(body.textContent ?? '', /6:00 PM America\/Sao_Paulo/)
  assert.match(body.textContent ?? '', /8:00 PM America\/Sao_Paulo/)
  await click('Choose deliverables')
  assert.match(
    body.textContent ?? '',
    /Add this deadline as a separate paragraph in both deliverables/,
  )
  assert.match(body.textContent ?? '', /Deadline: 2027-02-05T21:00:00.000Z/)
  await click('Cancel')
  allowed = false
  await click('Check again')
  assert.doesNotMatch(body.textContent ?? '', /Draft page/)
  assert.match(body.textContent ?? '', /Could not check/)
})

test('a newer decision blocks the old pairing while the current screen catches up', async () => {
  current = timedDecision()
  checkedVersion = 3
  await render()
  await click('Check deliverables')
  assert.match(body.textContent ?? '', /This decision was replaced/)
  assert.doesNotMatch(body.textContent ?? '', /Draft page|Choose deliverables/)
})
