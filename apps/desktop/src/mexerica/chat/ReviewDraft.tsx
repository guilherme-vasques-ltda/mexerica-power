import { useQuery } from '@tanstack/react-query'
import { MessageSquareText } from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../../api'
import { openInApp } from '../../app/workspace/openInApp'
import { botOfChannel } from '../../components/channels/botChats'
import { seedChannelComposer } from '../../components/channels/channelSeed'
import { Modal } from '../../components/Modal'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import type { AgentConversation } from '../../api/agent-types'

type Props = { teamId: string; sessionId: string; text: string }

export function ReviewDraft(props: Props) {
  const [open, setOpen] = useState<string>()
  const user = useCurrentUser()
  const label = t('Ask another Bot to review')

  const scope = JSON.stringify([user?.id, props.teamId, props.sessionId])

  if (!user || !props.text.trim()) return null

  return (
    <>
      <Button
        size="icon-sm"
        variant="ghost"
        title={label}
        aria-label={label}
        className="size-7 text-tertiary"
        onClick={() => setOpen(scope)}
      >
        <MessageSquareText className="size-3.5" />
      </Button>
      {open === scope && (
        <ReviewDialog key={scope} {...props} userId={user.id} onClose={() => setOpen(undefined)} />
      )}
    </>
  )
}

type Chat = AgentConversation & { generalAccess?: string; participantIds?: string[] }

function privateOwner(row: Chat, teamId: string, userId: string) {
  return (
    row.teamId === teamId &&
    row.isOwner === true &&
    row.owner?.id === userId &&
    row.generalAccess === 'none' &&
    !row.participantIds?.some((id) => id !== userId)
  )
}

function privateBot(row: Chat, teamId: string, userId: string) {
  const bot = botOfChannel(row)

  if (!bot || row.kind !== 'channel' || row.readOnly !== false || row.archivedAt || row.external)
    return null
  if (!privateOwner(row, teamId, userId)) return null

  return row.agentSessionIds?.length === 1 && row.agentSessionIds[0] === bot ? bot : null
}

// The sidebar can retain an older page. Read the selected chat again without its transcript.
function reviewDestination(teamId: string, userId: string, id: string) {
  return queryClient.query({
    queryKey: queryKeys.reviewDestination(teamId, userId, id),
    queryFn: async () => {
      const row = await api.agentGetConversation(id, teamId, {
        tail: 1,
        messages: 'omit',
        runtimeState: 'omit',
      })

      return row.sessionId === id ? privateBot(row, teamId, userId) : null
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
  })
}

function reviewOptions(rows: readonly Chat[], sessionId: string, teamId: string, userId: string) {
  const current = rows.find((row) => row.sessionId === sessionId)
  const source = botOfChannel(current) ?? current?.parentSessionId ?? sessionId

  return rows.flatMap((row) => {
    const bot = privateBot(row, teamId, userId)

    if (!bot || row.sessionId === sessionId || bot === source || bot === sessionId) return []

    return [
      {
        label: row.faces?.[0]?.name ?? row.title,
        description: row.title,
        id: row.sessionId,
        bot,
        value: JSON.stringify([row.sessionId, bot]),
      },
    ]
  })
}

function ReviewDialog({
  teamId,
  sessionId,
  text,
  userId,
  onClose,
}: Props & { userId: string; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null)
  const [checking, setChecking] = useState(false)
  const [content, edit] = useState(text)
  const [target, choose] = useState('')
  const rows = useQuery({ ...agentSessionsQuery(teamId), staleTime: 0 }, queryClient)
  const options = reviewOptions(rows.data ?? [], sessionId, teamId, userId)
  const selected = options.find((row) => row.value === target)
  const ready = rows.isSuccess && !rows.isFetching && Boolean(selected) && !checking

  async function prepare() {
    if (!ready || !content.trim() || !selected) return
    const node = panel.current

    setChecking(true)
    try {
      const bot = await reviewDestination(teamId, userId, selected.id)

      if (!node?.isConnected) return
      if (bot !== selected.bot) {
        choose('')
        toast.error(t('You can’t open this chat'))

        return
      }
    } catch (error) {
      if (node?.isConnected) toast.apiError(t('You can’t open this chat'), error)

      return
    } finally {
      if (node?.isConnected) setChecking(false)
    }
    const request = t(
      'Review the excerpt below. Point out mistakes and explain what you would change.',
    )
    const quote = content
      .trim()
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')

    seedChannelComposer(selected.id, `${request}\n\n${quote}`, { append: true })
    onClose()
    setSidebarMode(teamId, 0)
    openInApp(
      pageLocationForNavigation(
        emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: selected.id }),
      ).href,
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Ask another Bot to review')}
      width={500}
      closeOnBackdrop={false}
    >
      <div ref={panel} className="space-y-3 px-5 pb-5">
        <AppSelect
          ariaLabel={t('Choose a Bot')}
          placeholder={t('Choose a Bot')}
          value={target}
          options={options}
          disabled={checking || !rows.isSuccess || !options.length}
          onValueChange={choose}
        />
        {rows.isError && (
          <Button variant="secondary" onClick={() => void rows.refetch()}>
            {t('Retry')}
          </Button>
        )}
        {rows.isPending && <p role="status">{t('Loading…')}</p>}
        {rows.isSuccess && !options.length && (
          <p className="text-sm text-secondary">
            {t('Open a private chat with another Bot first.')}
          </p>
        )}
        <label className="block space-y-2 text-xs text-secondary">
          <span>{t('Edit the excerpt. You choose whether to send it in the other chat.')}</span>
          <textarea
            className={`${fieldClass} resize-y py-2`}
            value={content}
            disabled={checking}
            rows={7}
            onChange={(event) => edit(event.target.value)}
          />
        </label>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button disabled={!ready || !content.trim()} onClick={() => void prepare()}>
            {t('Open chat')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
