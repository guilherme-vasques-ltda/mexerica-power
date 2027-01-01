// Starting a Task on the issue: which Agent, and what is asked of it.
import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { Modal } from '../../../components/Modal'
import { Button } from '../../../components/ui/button'
import { locale, t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'

import { botsQuery } from './queries'
import { useStart } from './useStart'

import type { Issue } from '../../../../shared/mexerica/project-issues/model'
import type { Bot } from '../context'
import type { Where } from '../queries'

export function StartDialog({
  at,
  faces,
  issue,
  onClose,
  onStarted,
}: {
  at: Where
  /** How each Agent looks, by its id. */
  faces: ReadonlyMap<string, Bot>
  issue: Issue
  onClose: () => void
  onStarted: (sessionId: string) => void
}) {
  const bots = useQuery(botsQuery(at), queryClient)
  const [chosen, setChosen] = useState<string>()
  const [request, setRequest] = useState(() =>
    t('Do {id}: {title}', { id: issue.identifier, title: issue.title }),
  )
  /** One id per start: trying again after a failure is the same Task. */
  const id = useRef(crypto.randomUUID())
  const start = useStart(at, issue)
  const list = bots.data?.bots ?? []
  const botId = chosen ?? list[0]?.id
  const ready = Boolean(botId && request.trim()) && !start.isPending
  const submit = () => {
    if (!ready || !botId) return
    start.mutate(
      { id: id.current, botId, request: request.trim(), locale },
      { onSuccess: ({ sessionId }) => onStarted(sessionId) },
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Start a Task on {id}', { id: issue.identifier })}
      footer={
        <div className="flex items-center justify-end gap-2 px-5 py-3">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={!ready} onClick={submit}>
            {start.isPending ? t('Starting…') : t('Start Task')}
          </Button>
        </div>
      }
    >
      <div className="grid gap-3 px-5 pb-3">
        <div
          role="radiogroup"
          aria-label={t('Agent')}
          className="grid max-h-52 gap-1 overflow-auto"
        >
          {list.map((bot) => (
            <button
              key={bot.id}
              type="button"
              role="radio"
              aria-checked={bot.id === botId}
              onClick={() => setChosen(bot.id)}
              className="flex min-h-10 cursor-pointer items-center gap-2.5 rounded-lg border border-transparent px-2 text-start text-[13px] text-main outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus aria-checked:border-line-focus aria-checked:bg-state-selected"
            >
              <AgentAvatar agentId={bot.id} {...faces.get(bot.id)} size={24} showBadge={false} />
              <span className="truncate">{bot.name}</span>
            </button>
          ))}
          {!list.length && (
            <p role="status" className="text-[13px] text-tertiary">
              {bots.isPending
                ? t('Loading…')
                : bots.isError
                  ? t('Could not load your Agents.')
                  : t('None of your Agents may work with this Linear account.')}
            </p>
          )}
        </div>
        <label className="grid gap-1 text-[12.5px] text-secondary">
          {t('Request')}
          <textarea
            rows={4}
            maxLength={3800}
            dir="auto"
            value={request}
            onChange={(event) => setRequest(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
            }}
            className="resize-none rounded-lg border border-line-control bg-surface-raised p-2 text-[13px] text-main outline-none focus:border-line-focus"
          />
        </label>
      </div>
    </Modal>
  )
}
