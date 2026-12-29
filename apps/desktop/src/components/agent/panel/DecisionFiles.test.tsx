// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DecisionAnswer } from '../../../api/agent-chat-types'
import type {
  AttachmentReference,
  AttachmentUpload,
} from '../../../mexerica/files/attachment-upload'
import type { UserInfo } from '../../../types'

let selection: string[] = []
const uploaded: AttachmentUpload[] = []
const cancelled: string[] = []
const complete = new Map<string, (value: AttachmentReference) => void>()

const { DecisionOptions } = await import('./DecisionOptions')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')

test('only the second answer receives files and replacing a file in progress discards it', async () => {
  const dom = new Window()

  Object.assign(dom, {
    api: {
      selectLocalFile: async () => selection,
      mexericaDictationAccount: async () => null,
      mexericaAttachmentScope: async () => 'session',
      mexericaUploadAttachment: async (request: AttachmentUpload) => {
        uploaded.push(request)

        return new Promise<AttachmentReference>((resolve) => complete.set(request.path, resolve))
      },
      mexericaCancelAttachment: async (id: string) => {
        cancelled.push(id)
      },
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
  const box = dom.document.createElement('div')
  const answers: DecisionAnswer[] = []

  dom.document.body.append(box)
  const root = createRoot(box as unknown as HTMLElement)
  const files = { teamId: 'team', sessionId: 'conversation', requestId: 'request-two', revision: 4 }
  const questions = [
    { question: 'Color?', options: ['Blue', 'Red'], multiSelect: false },
    { question: 'Reference?', options: [], multiSelect: false },
  ]
  const client = new QueryClient()
  const render = (revision = 4) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <CurrentUserContext.Provider value={{ id: 'owner' } as UserInfo}>
            <DecisionOptions
              questions={questions}
              disabled={false}
              typeable
              files={{ ...files, revision }}
              revision={revision}
              onSubmit={(answer) => answers.push(answer)}
            />
          </CurrentUserContext.Provider>
        </QueryClientProvider>,
      ),
    )
  const button = (text: string) =>
    [...box.querySelectorAll('button')].find((b) => b.textContent === text)
  const click = (text: string) =>
    act(async () => {
      const target = button(text)

      expect(target).toBeDefined()
      target?.click()
    })
  const finish = (path: string, id: string) =>
    act(async () => {
      complete.get(path)?.({
        groupId: id,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        files: [{ fileName: path.split('/').pop()!, status: 'ready', size: 12 }],
      })
    })

  try {
    await render()
    expect(box.querySelectorAll('fieldset')[0]?.textContent).not.toContain('Attach files')
    await click('Blue')
    selection = ['/local/old.png']
    await click('Attach files')
    expect(uploaded[0]?.answer).toEqual({ requestId: 'request-two', revision: 4, index: 1 })
    expect(box.querySelector('progress')).toBeTruthy()
    selection = ['/local/new.png']
    await click('Replace')
    expect(cancelled).toContain(uploaded[0]?.uploadId)
    await finish('/local/old.png', 'old')
    expect(box.textContent).not.toContain('old.png')
    await finish('/local/new.png', 'new')
    await click('Send')
    expect(answers).toEqual([{ questions: [{ choices: ['Blue'] }, { attachments: ['new'] }] }])

    // An edited question cannot send the already uploaded attachment.
    await render(5)
    expect(box.textContent).not.toContain('new.png')
    expect(answers).toHaveLength(1)
  } finally {
    await act(async () => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
