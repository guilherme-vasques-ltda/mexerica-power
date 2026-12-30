// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { Message } from '../../components/agent/panel/model'
import type { ProjectOperation, ServerProject } from './contract'

const dom = new Window()
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
}
const calls: ProjectOperation[] = []
const opened: string[] = []
const project: ServerProject = {
  id: '9'.repeat(36),
  name: 'Demo',
  folder: 'Mexerica/demo',
  repos: [],
  instructions: '',
  visibility: 'private',
  memberIds: [],
  createdBy: 'owner',
  canEdit: true,
  revision: 1,
}
const messages: Pick<Message, 'id' | 'parts'>[] = [
  { id: 'public-demo', parts: [{ type: 'text', text: 'Demo on Friday.' }] },
  { id: 'negotiation', parts: [{ type: 'text', text: 'Set aside the negotiation.' }] },
]

for (const key of [
  'HTMLElement',
  'HTMLInputElement',
  'HTMLTextAreaElement',
  'Element',
  'Node',
  'MutationObserver',
]) {
  Object.defineProperty(globalThis, key, { configurable: true, value: Reflect.get(dom, key) })
}
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}
Object.assign(dom, {
  api: {
    mexericaProjects: async (_teamId: string, payload: ProjectOperation) => {
      calls.push(payload)
      if (calls.length === 1) return { ok: false, status: 429, message: 'Busy' }

      return { ok: true, value: project }
    },
  },
})
mock.module('./queries', () => ({ refreshProjects: async () => undefined }))
mock.module('./project-page', () => ({
  openProjectConversation: (_team: string, id: string) => opened.push(id),
}))
mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => {} } }))

const { SelectedProject } = await import('./SelectedProject')
const { createRoot } = await import('react-dom/client')
const body = dom.document.body
const target = body.appendChild(dom.document.createElement('div'))
const root = createRoot(target as unknown as HTMLElement)

const click = (label: string) =>
  act(async () => {
    const button = [...body.querySelectorAll('button')].find((node) => node.textContent === label)

    expect(button?.disabled, label).toBe(false)
    button?.click()
  })
const type = (label: string, value: string) =>
  act(async () => {
    const field = [...body.querySelectorAll('label')]
      .find((node) => node.textContent?.startsWith(label))
      ?.querySelector('input, textarea')
    const prototype =
      field instanceof dom.HTMLInputElement
        ? dom.HTMLInputElement.prototype
        : dom.HTMLTextAreaElement.prototype

    expect(field).toBeDefined()
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value)
    field?.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })

test('only reviewed decisions are submitted and an uncertain save resumes the same attempt', async () => {
  try {
    await act(async () =>
      root.render(
        <SelectedProject
          teamId="team"
          userId="owner"
          sessionId="session"
          messages={messages}
          onReturn={() => {}}
        >
          {(collect, reviewing) =>
            !reviewing && (
              <div>
                <button
                  onClick={() =>
                    collect({
                      messageId: 'public-demo',
                      text: 'Demo on Friday.',
                      authorName: 'Agent',
                    })
                  }
                >
                  Pick demo
                </button>
                <button
                  onClick={() =>
                    collect({
                      messageId: 'negotiation',
                      text: 'Set aside the negotiation.',
                      authorName: 'Agent',
                    })
                  }
                >
                  Pick negotiation
                </button>
              </div>
            )
          }
        </SelectedProject>,
      ),
    )
    await click('Pick demo')
    await click('Cancel')
    expect(calls).toEqual([])
    await click('Pick negotiation')
    await click('Add another')
    await click('Pick demo')
    await click('Remove')
    await type('Project name', 'Demo')
    await type('Description', 'Prepare the launch.')
    await type('Decision', 'Demo on Monday.')
    expect(body.textContent).toContain('Only me')
    await click('Create project')
    expect(opened).toEqual([])
    await click('Close')
    await click('Pick negotiation')
    expect(body.textContent).not.toContain('Set aside the negotiation.')
    await click('Close')
    await click('Review')
    await click('Try again')
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual(calls[0]!)
    expect(calls[1]).toMatchObject({
      kind: 'createSelectedProject',
      draft: {
        name: 'Demo',
        objective: 'Prepare the launch.',
        selections: [
          { messageId: 'public-demo', excerpt: 'Demo on Friday.', decision: 'Demo on Monday.' },
        ],
      },
    })
    expect(opened).toEqual([project.id])
  } finally {
    await act(async () => root.unmount())
    await dom.happyDOM.close()
  }
})
