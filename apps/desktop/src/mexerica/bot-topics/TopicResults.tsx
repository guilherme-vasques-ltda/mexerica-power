import { useQuery } from '@tanstack/react-query'
import { Quote } from 'lucide-react'
import { useId, useRef, useState } from 'react'

import { parseBotTopicResults, TOPIC_RESULT_ID } from '../../../shared/mexerica/bot-topics'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { useBotTopics } from './topics'

import type { BotTopicResult } from '../../../shared/mexerica/bot-topics'
import type { AgentPersistedMessage } from '../../api'

type Scope = { teamId: string; userId: string; channelId: string; bot: string }

function candidateTopicResults(messages: readonly AgentPersistedMessage[]) {
  return messages.flatMap(({ id, metadata, role }) =>
    role === 'user' &&
    TOPIC_RESULT_ID.test(id) &&
    metadata?.source === 'agent.thread' &&
    metadata.botTopicRelay?.kind === 'result' &&
    metadata.sender.type === 'agent' &&
    metadata.sender.id === metadata.sourceSessionId
      ? [id]
      : [],
  )
}

async function readResults({ teamId, channelId, bot }: Scope, messageIds: readonly string[]) {
  const response = await window.api.mexericaReadTopicResults(teamId, bot, channelId, messageIds)
  const results = parseBotTopicResults(response, messageIds)

  if (!results) throw new Error('Unexpected topic results response')

  return results
}

const resultTitle = (row: BotTopicResult) => row.title || t('Untitled')

function quoteResults(results: BotTopicResult[]) {
  return results
    .map((row) =>
      [resultTitle(row), ...row.text.split(/\r\n?|\n/u)].map((line) => `> ${line}`).join('\n'),
    )
    .join('\n\n')
}

export function TopicResults({
  scope,
  messages,
  onInsert,
}: {
  scope: Scope
  messages: readonly AgentPersistedMessage[]
  onInsert: (text: string) => void
}) {
  const messageIds = candidateTopicResults(messages)

  return messageIds.length ? (
    <TopicResultsButton scope={scope} messageIds={messageIds} onInsert={onInsert} />
  ) : null
}

function TopicResultsButton({
  scope,
  messageIds,
  onInsert,
}: {
  scope: Scope
  messageIds: string[]
  onInsert: (text: string) => void
}) {
  const { capabilities } = useBotTopics(scope.teamId, scope.bot)
  const [candidates, setCandidates] = useState<string[]>()

  if (!capabilities.includes('quote_results')) return null

  return (
    <div className="mb-1 flex justify-end">
      <Button variant="ghost" size="xs" onClick={() => setCandidates(messageIds)}>
        <Quote className="size-3.5" aria-hidden />
        {t('Quote topic results')}
      </Button>
      {candidates && (
        <TopicResultsReview
          scope={scope}
          candidates={candidates}
          onClose={() => setCandidates(undefined)}
          onInsert={onInsert}
        />
      )}
    </div>
  )
}

function TopicResultsReview({
  scope,
  candidates,
  onClose,
  onInsert,
}: {
  scope: Scope
  candidates: string[]
  onClose: () => void
  onInsert: (text: string) => void
}) {
  const [picked, setPicked] = useState<string[]>([])
  const [checking, setChecking] = useState(false)
  const inFlight = useRef(false)
  const panel = useRef<HTMLDivElement>(null)
  const previewHeading = useId()
  const results = useQuery(
    {
      ...NOW,
      queryKey: queryKeys.topicResults(
        scope.teamId,
        scope.userId,
        scope.channelId,
        scope.bot,
        candidates,
      ),
      queryFn: () => readResults(scope, candidates),
      gcTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
    queryClient,
  )
  const selected = results.data?.filter((row) => picked.includes(row.messageId)) ?? []

  async function confirm() {
    if (!selected.length || inFlight.current) return
    const node = panel.current

    inFlight.current = true
    setChecking(true)
    try {
      const current = await readResults(
        scope,
        selected.map((row) => row.messageId),
      )

      if (!node?.isConnected) return
      const unchanged =
        current.length === selected.length &&
        current.every((row, index) => {
          const original = selected[index]

          return (
            original?.messageId === row.messageId &&
            original.title === row.title &&
            original.text === row.text
          )
        })

      if (!unchanged) {
        setPicked([])
        void results.refetch()
        toast.error(t('Topic results changed. Select them again.'))

        return
      }
      onInsert(quoteResults(selected))
      onClose()
    } catch (error) {
      if (node?.isConnected)
        toast.apiError(t('Could not read topic results'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      inFlight.current = false
      if (node?.isConnected) setChecking(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Quote topic results')}
      width={680}
      footer={
        <ModalFooter>
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            disabled={!selected.length || checking || results.isFetching || results.isError}
            onClick={() => void confirm()}
          >
            {checking ? t('Checking…') : t('Add to draft')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody>
        <div ref={panel} aria-busy={checking || results.isFetching}>
          {results.isPending ? (
            <p role="status">{t('Loading…')}</p>
          ) : results.isError ? (
            <ModalEmpty title={t('Could not read topic results')}>
              <Button variant="secondary" onClick={() => void results.refetch()}>
                {t('Try again')}
              </Button>
            </ModalEmpty>
          ) : results.data.length === 0 ? (
            <ModalEmpty title={t('No results')} />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <ul className="min-w-0 space-y-1">
                {results.data.map((row) => {
                  const checked = picked.includes(row.messageId)

                  return (
                    <li key={row.messageId}>
                      <label
                        className={`flex cursor-pointer items-start gap-2 rounded-lg p-2 ${checked ? 'bg-state-selected' : 'hover:bg-state-hover'}`}
                      >
                        <Checkbox
                          className="mt-0.5"
                          checked={checked}
                          disabled={checking}
                          onCheckedChange={(on) =>
                            setPicked((before) =>
                              on
                                ? [...before, row.messageId]
                                : before.filter((id) => id !== row.messageId),
                            )
                          }
                        />
                        <span className="min-w-0 break-words">
                          <span className="block font-medium">{resultTitle(row)}</span>
                          <span className="line-clamp-2 whitespace-pre-wrap text-secondary">
                            {row.text}
                          </span>
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
              <section aria-labelledby={previewHeading} className="min-w-0 space-y-3">
                <h3 id={previewHeading} className="font-medium">
                  {t('Draft preview')}
                </h3>
                {selected.length === 0 && (
                  <p className="text-secondary">{t('Select results to preview their quotes.')}</p>
                )}
                {selected.map((row) => (
                  <blockquote
                    key={row.messageId}
                    className="border-s-2 border-line-control ps-3 [overflow-wrap:anywhere]"
                  >
                    <p className="font-medium">{resultTitle(row)}</p>
                    <p className="whitespace-pre-wrap text-secondary">{row.text}</p>
                  </blockquote>
                ))}
              </section>
            </div>
          )}
        </div>
      </ModalBody>
    </Modal>
  )
}
