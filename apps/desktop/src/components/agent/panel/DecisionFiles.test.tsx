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

test('keeps files with their answer and saves inline images in sentence order, including replacement and removal', async () => {
  const dom = new Window()

  Object.assign(dom, {
    api: {
      selectLocalFile: async () => selection,
      getPathForFile: (file: File) => `/local/${file.name}`,
      readImageAttachment: async () => null,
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
  const render = (revision = 4, mount = 'first') =>
    act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <CurrentUserContext.Provider value={{ id: 'owner' } as UserInfo}>
            <DecisionOptions
              key={mount}
              unsent={{ id: files.requestId, scope: 'test-question', of: String(revision) }}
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

    await click('Blue')
    let editor = box.querySelector<HTMLElement>('[contenteditable]')!

    await act(async () => {
      editor.textContent = 'Use the cut of and the color of.'
      editor.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    async function paste(file: string, caret: string) {
      await act(async () => {
        const node = [...editor.childNodes].find(
          (child) => child.nodeType === dom.Node.TEXT_NODE && child.textContent?.includes(caret),
        )!
        const range = dom.document.createRange()

        range.setStart(node, node.textContent!.indexOf(caret) + caret.length)
        range.collapse(true)
        dom.getSelection().removeAllRanges()
        dom.getSelection().addRange(range)
        const data = new dom.DataTransfer()

        data.items.add(new dom.File(['pixels'], file, { type: 'image/png' }))
        editor.dispatchEvent(
          new dom.ClipboardEvent('paste', { clipboardData: data, bubbles: true }),
        )
      })
    }

    // Insert the second instruction's reference first, then complete its upload last.
    await paste('late.png', 'color of')
    await paste('first.png', 'cut of')
    expect(editor.textContent).toMatch(/cut of Image #1 .*color of Image #2/)
    const late = uploaded.find((item) => item.path === '/local/late.png')!
    const replaceLate = [...box.querySelectorAll('button')].find(
      (control) =>
        control.textContent === 'Replace' &&
        control.parentElement?.textContent?.includes('late.png'),
    )!

    selection = ['/local/replacement.png']
    await act(async () => replaceLate.click())
    expect(cancelled).toContain(late.uploadId)
    await finish('/local/late.png', 'late')
    await finish('/local/first.png', 'first')
    expect(button('Send')?.disabled ?? true).toBe(true)
    await finish('/local/replacement.png', 'replacement')
    expect(editor.querySelectorAll('[data-answer-photo]')[1]?.getAttribute('title')).toBe(
      'replacement.png',
    )
    // Closing the card retains the two photos and their position in a same-revision draft.
    await render(5, 'reopened')
    editor = box.querySelector<HTMLElement>('[contenteditable]')!
    expect(editor.textContent).toMatch(/cut of Image #1 .*color of Image #2/)
    expect(editor.querySelectorAll('[data-answer-photo]')[1]?.getAttribute('title')).toBe(
      'replacement.png',
    )
    const select = (all: boolean) => {
      const range = dom.document.createRange()

      range.selectNodeContents(editor)
      if (!all) range.collapse(false)
      dom.getSelection().removeAllRanges()
      dom.getSelection().addRange(range)
    }

    await act(async () => {
      select(false)
      const data = new dom.DataTransfer()

      data.setData('text/plain', ' Keep it.')
      data.setData('text/html', '<strong>Keep it.</strong>')
      editor.dispatchEvent(new dom.ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
      editor.dispatchEvent(
        new dom.KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }),
      )
    })
    expect(answers).toHaveLength(1)
    expect(editor.querySelector('strong')).toBeNull()
    select(true)
    const copied = new dom.DataTransfer()

    editor.dispatchEvent(new dom.ClipboardEvent('copy', { clipboardData: copied, bubbles: true }))
    expect(copied.getData('text/html')).toBe('')
    expect(copied.getData('text/plain')).toContain('Keep it.')
    expect(copied.getData('text/plain')).not.toContain('/local/')
    await click('Send')
    expect(answers.at(-1)).toEqual({
      questions: [
        { choices: ['Blue'] },
        {
          text: 'Use the cut of [Image #1] and the color of [Image #2]. Keep it.',
          attachments: ['first', 'replacement'],
        },
      ],
    })

    // Removing an inline chip removes the file and closes the numbering gap.
    await act(async () => {
      editor.querySelector('[data-answer-photo]')!.remove()
      editor.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    expect(editor.textContent).not.toContain('Image #2')
    await click('Send')
    expect(answers.at(-1)?.questions?.[1]?.attachments).toEqual(['replacement'])

    // The user can edit an overlong draft. Sending it must leave it and the file in place.
    const count = answers.length

    await act(async () => {
      editor.prepend(dom.document.createTextNode('x'.repeat(8_001)))
      editor.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    await click('Send')
    expect(answers).toHaveLength(count)
    expect(editor.textContent).toContain('x'.repeat(8_001))
    expect(editor.querySelector('[data-answer-photo]')).not.toBeNull()

    // A document alone is a draft too, even before choosing or typing an answer.
    await render(6, 'document')
    selection = ['/local/brief.pdf']
    await click('Attach files')
    await finish('/local/brief.pdf', 'brief')
    await render(6, 'document-reopened')
    expect(box.textContent).toContain('brief.pdf')
    await click('Discard draft')
    expect(box.textContent).not.toContain('brief.pdf')
  } finally {
    await act(async () => root.unmount())
    await dom.happyDOM.close()
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
