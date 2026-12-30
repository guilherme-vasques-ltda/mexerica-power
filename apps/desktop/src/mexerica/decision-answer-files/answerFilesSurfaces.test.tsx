// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { realClock } from '../../../test-fixtures/clock/jump-clock.bun.mjs'
import { AnsweredNotice } from '../../components/agent/panel/AnsweredNotice'
import { ChoiceCard } from '../../components/agent/panel/ChoiceCard'
import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { requestQuestion } from '../../components/agent/panel/replyTarget'
import { CurrentUserContext } from '../../hooks/useCurrentUser'
import { DecisionCard } from '../../views/inbox/DecisionCard'
import { cardAnswers, replyInInbox } from '../../views/inbox/useInbox'
import { atRevision } from '../decision-revision'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { UserInfo } from '../../types'
import type { AttachmentReference, AttachmentUpload } from '../files/attachment-upload'

realClock()

const logo = '/logo/imagem.png'
const before = '/before/imagem.png'
const after = '/after/imagem.png'
const pngHeader = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2'
const previews: Record<string, string> = {
  [logo]: `${pngHeader}AAAAF0lEQVR4nGP8z0AaYCJR/aiGUQ1DSAMAQC4BH2bjRnMAAAAASUVORK5CYII=`,
  [before]: `${pngHeader}AAAAGUlEQVR4nGNkYPjPQApgIkn1qIZRDUNKAwA+MAEfWiW9ygAAAABJRU5ErkJggg==`,
  [after]: `${pngHeader}AAAAGElEQVR4nGNkaGAgCTCRpnxUw6iGoaQBALsfAKDg6Y6zAAAAAElFTkSuQmCC`,
}
const name = 'imagem.png'
const groups = ['1'.repeat(24), '2'.repeat(24)]
const place = { teamId: 'team', sessionId: 'conversation' }
const { teamId, sessionId } = place
const askedAt = '2026-01-01T00:00:00.000Z'
const questions = ['Logo?', 'Reference?'].map((question) => ({
  question,
  options: [],
  multiSelect: false,
}))
const conversation: AgentConversation = {
  ...place,
  title: 'Images',
  firstMessage: '',
  messageCount: 0,
  createdAt: askedAt,
  lastActiveAt: askedAt,
}

for (const surface of ['Conversation', 'Inbox']) {
  test(`${surface} keeps two images with the same name through replacement, retry and reopening`, async () => {
    const dom = new Window()
    const box = dom.document.createElement('div')
    const client = new QueryClient()
    const changes = new Map<string, ReturnType<typeof Promise.withResolvers<AttachmentReference>>>()
    const uploads: AttachmentUpload[] = []
    const cancelled: string[] = []
    const sends: DecisionAnswer[] = []
    const resolved: string[] = []
    let selection = Promise.resolve<string[]>([])
    let delivered = false
    const request = {
      id: `request-${surface}`,
      category: 'preference',
      question: 'Attach both images',
      options: [],
      questions,
      askedAt,
      revision: 4,
      status: 'open',
      answerFiles: true,
    } satisfies AgentInputRequest

    dom.document.body.append(box)
    Object.assign(dom, {
      api: {
        selectLocalFile: () => selection,
        readImageAttachment: async (path: string) => ({ url: previews[path] }),
        mexericaDictationAccount: async () => null,
        mexericaAttachmentScope: async () => 'session',
        mexericaUploadAttachment: async (upload: AttachmentUpload) => {
          const result = Promise.withResolvers<AttachmentReference>()

          uploads.push(upload)
          changes.set(upload.uploadId, result)

          return result.promise
        },
        mexericaCancelAttachment: async (id: string) => {
          cancelled.push(id)
        },
        onMexericaAttachmentProgress: () => () => {},
        agentAnswerDecision: async (
          _session: string,
          _request: string,
          _team: string,
          answer: DecisionAnswer,
        ) => {
          sends.push(answer)
          if (sends.length === 1) throw new Error('Could not send your answer')
        },
        fileTransferResolve: async ({ groupId }: { groupId: string }) => {
          resolved.push(groupId)

          return {
            groupId,
            direction: 'upload',
            status: 'ready',
            createdAt: askedAt,
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            ...(delivered && { deliveredAt: askedAt }),
            files: [
              {
                id: `item-${groupId}`,
                fileName: name,
                status: 'ready',
                size: 100,
                contentType: 'image/png',
                downloadUrl: previews[groupId === groups[0] ? logo : after],
              },
            ],
          }
        },
      },
    })
    const globals = {
      window: dom,
      document: dom.document,
      HTMLElement: dom.HTMLElement,
      HTMLInputElement: dom.HTMLInputElement,
      Element: dom.Element,
      Node: dom.Node,
      ResizeObserver: dom.ResizeObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
    }
    const original = Object.keys(globals).map(
      (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
    )

    for (const [key, value] of Object.entries(globals))
      Object.defineProperty(globalThis, key, { configurable: true, value })
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(box as unknown as HTMLElement)
    const open = [requestQuestion(request)]
    const form =
      surface === 'Inbox' ? (
        <DecisionCard
          {...{ teamId, conversation, request }}
          bot={undefined}
          keys={false}
          onAnswer={(answer) =>
            replyInInbox(teamId, sessionId, request.id, atRevision(answer, request), () => {})
          }
          onSnooze={() => {}}
          onDismiss={() => {}}
          onOpenSource={() => {}}
        />
      ) : (
        <ConnectCardContext.Provider
          value={{
            openQuestions: open,
            answer: cardAnswers(teamId, sessionId, open),
            send: () => false,
          }}
        >
          <ChoiceCard
            toolCallId={request.id}
            category={request.category}
            question={request.question}
            options={[]}
            questions={questions}
            state="open"
          />
        </ConnectCardContext.Provider>
      )
    const render = (screen: 'form' | 'history' | 'closed') =>
      act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <CurrentUserContext.Provider value={{ id: 'owner' } as UserInfo}>
              <CardConversationContext.Provider value={place}>
                {screen === 'form'
                  ? form
                  : screen === 'history' && (
                      <AnsweredNotice
                        sentAt={askedAt}
                        notice={{
                          requestId: request.id,
                          answeredBy: 'Alex',
                          question: request.question,
                          options: [],
                          answers: questions.map(({ question }) => ({
                            question,
                            answer: '(files attached)',
                          })),
                        }}
                        snapshot={{
                          options: [[], []],
                          files: sends.at(-1)?.questions?.flatMap(({ attachments }, index) =>
                            (attachments ?? []).map((groupId) => ({
                              index,
                              groupId,
                              fileName: name,
                            })),
                          ),
                        }}
                      />
                    )}
              </CardConversationContext.Provider>
            </CurrentUserContext.Provider>
          </QueryClientProvider>,
        )
      })
    const field = (index: number) => box.querySelectorAll('fieldset')[index]!
    const click = (label: string, index?: number) =>
      act(async () => {
        const target = [
          ...(index === undefined ? box : field(index)).querySelectorAll('button'),
        ].find(
          (button) =>
            button.textContent?.trim() === label || button.getAttribute('aria-label') === label,
        )

        expect(target?.disabled, `clicking ${label}`).toBe(false)
        target?.click()
      })
    const showPreviews = (second: string) => {
      expect(field(0).querySelector('img')?.getAttribute('src')).toBe(previews[logo]!)
      expect(field(1).querySelector('img')?.getAttribute('src')).toBe(previews[second]!)
    }
    const finish = (upload: AttachmentUpload, groupId: string) =>
      act(async () => {
        changes.get(upload.uploadId)!.resolve({
          groupId,
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          files: [{ fileName: name, size: 100, status: 'ready' }],
        })
      })
    const choose = async (path: string, label: string, index: number) => {
      selection = Promise.resolve([path])
      await click(label, index)

      return uploads.at(-1)!
    }
    const reopenHistory = async () => {
      await render('closed')
      await render('history')
      await act(async () =>
        box.querySelectorAll('button[aria-expanded="false"]').forEach((button) => button.click()),
      )
      await act(async () => new Promise((resolve) => setTimeout(resolve, 30)))
    }

    try {
      await render('form')
      const first = await choose(logo, 'Attach files', 0)
      const removed = await choose(before, 'Attach files', 1)

      expect(first.answer).toEqual({ requestId: request.id, revision: 4, index: 0 })
      expect(removed.answer).toEqual({ requestId: request.id, revision: 4, index: 1 })
      showPreviews(before)
      await finish(first, groups[0]!)
      const late = Promise.withResolvers<string[]>()

      selection = late.promise
      await click('Replace', 1)
      await click('Remove', 1)
      await act(async () => late.resolve([after]))
      expect(uploads).toHaveLength(2)
      expect(cancelled).toEqual([removed.uploadId])

      const stale = await choose(before, 'Attach files', 1)
      const superseded = Promise.withResolvers<string[]>()

      selection = superseded.promise
      await click('Replace', 1)
      const failed = await choose(after, 'Replace', 1)

      await act(async () => superseded.resolve([before]))
      expect(uploads.at(-1)).toBe(failed)
      expect(cancelled).toEqual([removed.uploadId, stale.uploadId])
      await finish(stale, 'stale')
      await act(async () => changes.get(failed.uploadId)!.reject(new Error('Upload interrupted')))
      showPreviews(after)
      expect(field(0).textContent).toContain('Ready')
      expect(field(1).textContent).toContain('Upload failed')
      await click('Retry', 1)
      const retried = uploads.at(-1)!

      expect(retried.uploadId).not.toBe(failed.uploadId)
      expect(retried.answer).toEqual(failed.answer)
      expect(retried.path).toBe(after)
      await finish(retried, groups[1]!)
      await click('Send')
      await render('closed')
      await render('form')
      showPreviews(after)
      await click('Send')
      expect(sends).toHaveLength(2)
      expect(sends[1]).toEqual(sends[0]!)
      expect(sends[1]).toMatchObject({
        revision: 4,
        questions: groups.map((groupId) => ({ attachments: [groupId] })),
      })

      await reopenHistory()
      expect(new Set(resolved)).toEqual(new Set(groups))
      expect([...box.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([
        previews[logo],
        previews[after],
      ])
      delivered = true
      await reopenHistory()
      expect(box.querySelectorAll('img')).toHaveLength(0)
      expect([...box.querySelectorAll('li')].map((item) => item.textContent)).toEqual([name, name])
    } finally {
      await act(async () => root.unmount())
      client.clear()
      await dom.happyDOM.close()
      for (const [key, descriptor] of original) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  }, 90_000)
}
