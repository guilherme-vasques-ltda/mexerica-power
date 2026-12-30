// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

test('continuing with another Agent only opens the reviewed draft after a fresh check', async () => {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    navigator: dom.navigator,
    HTMLElement: dom.HTMLElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    getComputedStyle: dom.getComputedStyle.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  let owned = true
  let waitForLatest: Promise<void> | undefined
  const bot = {
    botId: 'sales',
    name: 'Vendas',
    summary: 'Negociações',
    ready: true,
    busy: false,
    capabilities: [],
    access: 'delegate',
    owned: true,
  }
  const proposal = {
    id: 'offer',
    kind: 'handoff',
    name: 'Vendas',
    botId: 'sales',
    originSessionId: 'inbox',
    role: 'Private background',
    createdAt: '2026-12-29T12:00:00.000Z',
  }
  const opened: string[][] = []
  const decisions: unknown[][] = []
  const client = await import('../berga/client')

  mock.module('../berga/client', () => ({
    ...client,
    readTower: async () => {
      await waitForLatest

      return { bots: [{ ...bot, owned }], proposals: [proposal] }
    },
    answerProposal: async (...args: unknown[]) => {
      decisions.push(args)

      return {}
    },
  }))
  const { setStorageAccount } = await import('../../app/accountStorage')
  const { SpecialistDraft } = await import('./draft-context')
  const { setSpecialistPilot, enrolledSpecialistPilot } = await import('./preference')
  const { SpecialistChoice } = await import('./SpecialistChoice')
  const { createRoot } = await import('react-dom/client')
  const { queryClient } = await import('../../lib/query/client')
  const { bergaKeys } = await import('../berga/queries')
  const teamId = 'team'
  const userId = 'viewer'
  const cacheKey = bergaKeys.tower(teamId, userId)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = () =>
    act(async () => {
      const actual = { pages: [{ bots: [bot], proposals: [proposal] }], pageParams: [''] }

      queryClient.setQueryData(cacheKey, actual)
      root.render(
        createElement(
          SpecialistDraft.Provider,
          {
            value: (...args: string[]) => {
              opened.push(args)
            },
          },
          createElement(SpecialistChoice, { teamId, userId, sessionId: 'inbox' }),
        ),
      )
    })
  const click = (label: string) =>
    act(async () =>
      [...dom.document.querySelectorAll('button')]
        .find((button) => button.textContent === label)
        ?.click(),
    )

  async function typeDraft(text: string) {
    const field = dom.document.querySelector('textarea')!

    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!

      set.call(field, text)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  }

  try {
    setStorageAccount('viewer@server')
    await render()
    assert.doesNotMatch(container.textContent ?? '', /Continue with Vendas/)
    await act(async () => setSpecialistPilot(teamId, userId, true))
    assert.equal(enrolledSpecialistPilot('other-team', userId), undefined)
    assert.equal(enrolledSpecialistPilot(teamId, 'other-viewer'), undefined)
    await click('Continue with Vendas')
    assert.equal(dom.document.querySelector('textarea')?.value, '')
    await click('Add to draft')
    assert.equal(dom.document.querySelector('textarea')?.value, 'Private background')
    await typeDraft('Pergunta revisada')
    assert.deepEqual(opened, [])
    await click('Open with draft')
    assert.deepEqual(opened, [['sales', 'team', 'Pergunta revisada']])
    assert.deepEqual(decisions, [['team', 'offer', 'draft']])
    await render()
    assert.doesNotMatch(container.textContent ?? '', /Continue with Vendas/)

    // A new pending offer is eligible, but not once the person loses ownership during review.
    proposal.id = 'new-offer'
    await render()
    await click('Continue with Vendas')
    await typeDraft('Never share this text')
    proposal.id = 'replacement'
    await render()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    await click('Continue with Vendas')
    assert.equal(dom.document.querySelector('textarea')?.value, '')
    await typeDraft('Text for new proposal')
    owned = false
    await click('Open with draft')
    assert.equal(opened.length, 1)
    assert.deepEqual(decisions, [['team', 'offer', 'draft']])
    // A switch during revalidation may not open a draft or answer a proposal on the next account.
    owned = true
    proposal.id = 'account-switch'
    await render()
    await click('Continue with Vendas')
    await typeDraft('This text belongs to the first account')
    let finishCheck!: () => void

    waitForLatest = new Promise<void>((resolve) => {
      finishCheck = resolve
    })
    await click('Open with draft')
    setStorageAccount('viewer@other-server')
    await act(async () => {
      finishCheck()
      await waitForLatest
    })
    assert.equal(enrolledSpecialistPilot(teamId, userId), undefined)
    assert.equal(opened.length, 1)
    assert.deepEqual(decisions, [['team', 'offer', 'draft']])
    await render()
    assert.doesNotMatch(container.textContent ?? '', /Continue with Vendas/)

    // Leaving the pilot closes the review and returning requires fresh text.
    setStorageAccount('viewer@server')
    await render()
    await click('Continue with Vendas')
    await typeDraft('Discard when leaving the pilot')
    await act(async () => setSpecialistPilot(teamId, userId, false))
    await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    assert.equal(dom.document.querySelector('textarea'), null)
    assert.doesNotMatch(container.textContent ?? '', /Continue with Vendas/)
    await act(async () => setSpecialistPilot(teamId, userId, true))
    await click('Continue with Vendas')
    assert.equal(dom.document.querySelector('textarea')?.value, '')
  } finally {
    await act(async () => root.unmount())
    setStorageAccount(null)
    queryClient.clear()
    await dom.happyDOM.close()
  }
})
