import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const teamId = 'team'
const userId = 'viewer'

test('a request the Agent answered can be taken to one specialist and back', async () => {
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

  const client = await import('../berga/client')
  const sales = {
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
    id: 'proposal',
    kind: 'handoff',
    name: 'Vendas',
    botId: 'sales',
    originSessionId: 'inbox',
    role: 'The request the Agent wrote',
    createdAt: '2026-12-29T12:00:00.000Z',
  }
  let proposals: (typeof proposal)[] = []
  let suggested = 'sales'
  let failure: string | undefined
  const reads: string[] = []
  const answers: unknown[] = []

  mock.module('../berga/client', () => ({
    ...client,
    readTower: async () => ({ bots: [sales], proposals }),
    request: async (_team: string, op: { kind: string; sessionId: string; choice?: unknown }) => {
      if (op.kind === 'specialistView') {
        reads.push(op.sessionId)

        return {
          suggestion: {
            id: 'request',
            botId: suggested,
            name: suggested === 'sales' ? 'Vendas' : 'Inbox',
            reason: 'sales',
            excerpt: 'Negociar o prazo. Referência privada Caderno49.',
            consultationAvailable: true,
          },
        }
      }
      if (failure) throw new client.BergaError('refused', 409, failure)
      answers.push(op.choice)

      return {}
    },
  }))
  const { setStorageAccount } = await import('../../app/accountStorage')
  const { SpecialistDraft } = await import('./draft-context')
  const { setSpecialistPilot } = await import('./preference')
  const { SpecialistChoice } = await import('./SpecialistChoice')
  const { createRoot } = await import('react-dom/client')
  const { queryClient } = await import('../../lib/query/client')
  const { bergaKeys } = await import('../berga/queries')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const opened: string[][] = []
  const returned: string[] = []
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  const render = async (sessionId: string, name: string, revision?: string) => {
    queryClient.setQueryData(bergaKeys.tower(teamId, userId), {
      pages: [{ bots: [sales], proposals }],
      pageParams: [''],
    })
    await act(async () =>
      root.render(
        createElement(
          SpecialistDraft.Provider,
          { value: (...args: string[]) => void opened.push(args) },
          createElement(SpecialistChoice, {
            teamId,
            userId,
            sessionId,
            name,
            revision,
            onOpen: (id) => void returned.push(id),
          }),
        ),
      ),
    )
    await settle()
  }
  const buttons = () => [...dom.document.querySelectorAll('button')].map((b) => b.textContent)
  const click = async (label: string) => {
    const found = [...dom.document.querySelectorAll('button')].filter(
      (button) => button.textContent === label,
    )

    assert.ok(found.length, label)
    await act(async () => found.at(-1)!.click())
    await settle()
  }
  const field = () => dom.document.querySelector('textarea')

  async function write(text: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')!.set!.call(
        field(),
        text,
      )
      field()!.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  }

  try {
    setStorageAccount('viewer@server')
    await render('inbox', 'Inbox', 'answer-1')
    assert.deepEqual(reads, [], 'nothing is even asked before the person joins the pilot')
    await render('inbox', 'Inbox')
    await act(async () => setSpecialistPilot(teamId, userId, true))
    await settle()
    assert.deepEqual(reads, [], 'nothing is offered while the request has no answer')

    // The Agent's own proposal is the only offer when both could apply.
    proposals = [proposal]
    await render('inbox', 'Inbox', 'answer-1')
    assert.equal(buttons().filter((label) => label === 'Continue with Vendas').length, 1)
    await click('Consult and return')
    assert.match(dom.document.body.textContent ?? '', /The request the Agent wrote/)
    await click('Cancel')
    proposals = []

    // A consultation sends only what is left in the field, and a doubtful one keeps it.
    await render('inbox', 'Inbox', 'answer-2')
    await click('Consult and return')
    assert.match(field()!.value, /Caderno49/)
    await write('Negociar o prazo.')
    failure = 'specialist_unconfirmed'
    await click('Consult and return')
    assert.equal(field()!.value, 'Negociar o prazo.')
    assert.deepEqual(answers, [])
    failure = undefined
    await click('Consult and return')
    assert.deepEqual(answers.splice(0), [
      { id: 'request', botId: 'sales', action: 'consult', reviewed: 'Negociar o prazo.' },
    ])
    assert.match(container.textContent ?? '', /The answer returns to this conversation/)
    assert.ok(!buttons().includes('Continue with Vendas'))

    // Continuing opens a draft; its text never goes to the server.
    await render('inbox', 'Inbox', 'answer-3')
    await click('Continue with Vendas')
    assert.equal(field()!.value, '')
    await write('Prazo sexta.')
    await click('Open with draft')
    assert.deepEqual(answers.splice(0), [{ id: 'request', botId: 'sales', action: 'continue' }])
    assert.deepEqual(opened, [['sales', teamId, 'Prazo sexta.']])

    // The specialist offers the way back, and never hands the request to where it came from.
    suggested = 'inbox'
    await render('sales', 'Vendas', 'answer-4')
    assert.deepEqual(buttons(), ['Back to Inbox'])
    await click('Back to Inbox')
    assert.deepEqual(returned, ['inbox'])
    assert.ok(!buttons().includes('Back to Inbox'))

    suggested = 'sales'
    await render('inbox', 'Inbox', 'answer-5')
    await click('Continue here')
    assert.deepEqual(answers, [{ id: 'request', botId: 'sales', action: 'dismiss' }])
    assert.deepEqual(buttons(), [])
  } finally {
    await act(async () => root.unmount())
    setStorageAccount(null)
    queryClient.clear()
    await dom.happyDOM.close()
  }
})
