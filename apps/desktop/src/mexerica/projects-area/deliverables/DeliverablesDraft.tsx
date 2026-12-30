import { MessageSquarePlus } from 'lucide-react'
import { useRef, useState } from 'react'

import { api } from '../../../api'
import { openInApp } from '../../../app/workspace/openInApp'
import { composerDraftKey } from '../../../components/agent/panel/composerDrafts'
import { Modal } from '../../../components/Modal'
import { setSidebarMode } from '../../../components/sidebar/sidebarModeStore'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../../lib/appRoutes'
import { privateOwner } from '../../chat/private-bot'
import { queueDraftLinks } from '../../draft-links/pendingLinks'
import { useCapability } from '../../projects/queries'

import { listDeliverables } from './client'
import { deliverableMentionUrl } from './mention'
import { conversationCanAskDeliverables } from './summary'

import type { AgentConversation } from '../../../api/agent-types'
import type { Chat } from '../../chat/private-bot'
import type { DeliverableSummary } from './contract'

type Scope = { teamId: string; projectId: string; userId: string }
type Props = Scope & {
  items: DeliverableSummary[]
  sessions: AgentConversation[] | undefined
  onRefresh: () => void
}

/** Only the person's writable, private conversations and jobs in the project. */
function isDestination(row: Chat, scope: Scope): boolean {
  return (
    conversationCanAskDeliverables(row, scope.projectId) &&
    privateOwner(row, scope.teamId, scope.userId) &&
    row.readOnly === false &&
    !row.archivedAt &&
    !row.external &&
    !row.externalBotDirect &&
    !row.externalBotPrivateRoom &&
    !row.activitySource?.linkedSlackThread &&
    !row.triggerRun
  )
}

export function DeliverablesDraft(props: Props) {
  const enabled = useCapability(props.teamId, 'deliverableMentions')
  const [open, setOpen] = useState(false)

  if (!enabled) return null

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <MessageSquarePlus className="size-3.5 text-link" aria-hidden />
        {t('Add to draft')}
      </Button>
      {open && <DraftDialog {...props} close={() => setOpen(false)} />}
    </>
  )
}

function DraftDialog({
  items,
  sessions,
  onRefresh,
  close,
  ...scope
}: Props & { close: () => void }) {
  const { teamId, projectId } = scope
  const panel = useRef<HTMLDivElement>(null)
  const [target, choose] = useState('')
  const [busy, setBusy] = useState(false)
  const choices =
    sessions
      ?.filter((row) => isDestination(row, scope))
      .map((row) => ({ value: row.sessionId, label: row.title })) ?? []
  const available = choices.some(({ value }) => value === target)

  async function prepare() {
    if (busy || !available) return
    const node = panel.current

    setBusy(true)
    try {
      const [row, latest] = await Promise.all([
        api.agentGetConversation(target, teamId, { messages: 'omit', runtimeState: 'omit' }),
        listDeliverables(teamId, projectId),
      ])

      if (!node?.isConnected) return
      if (row.sessionId !== target || !isDestination(row, scope)) {
        toast.error(t('You can’t open this chat'))
        choose('')

        return
      }
      const readable = new Set(
        latest.filter((item) => item.projectId === projectId).map((item) => item.id),
      )
      const missing = items.find((item) => !readable.has(item.id))

      if (missing) {
        toast.error(t('This deliverable changed elsewhere. Close and open it again.'))
        onRefresh()

        return
      }
      const queued = queueDraftLinks(
        scope.userId,
        composerDraftKey(teamId, target),
        items.map(({ id }) => deliverableMentionUrl(teamId, projectId, id)),
      )

      if (!queued) return
      close()
      setSidebarMode(teamId, 0)
      openInApp(
        pageLocationForNavigation(
          emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: target }),
        ).href,
      )
    } catch (error) {
      if (node?.isConnected)
        toast.apiError(t('Could not prepare the draft'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      if (node?.isConnected) setBusy(false)
    }
  }

  const label = t('Choose a conversation')

  return (
    <Modal open onClose={close} title={t('Add to draft')} width={460} closeOnBackdrop={false}>
      <div ref={panel} className="space-y-3 px-5 pb-5">
        <ul className="max-h-28 space-y-1 overflow-y-auto text-[13px] text-secondary">
          {items.map(({ id, title }) => (
            <li key={id} className="break-words">
              {title}
            </li>
          ))}
        </ul>
        {choices.length > 0 ? (
          <AppSelect
            ariaLabel={label}
            placeholder={label}
            value={target}
            options={choices}
            onValueChange={choose}
            disabled={busy}
          />
        ) : (
          <p role="status" className="text-[13px] text-secondary">
            {t('No conversations to show.')}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close}>
            {t('Cancel')}
          </Button>
          <Button disabled={!available || busy} onClick={() => void prepare()}>
            {busy ? t('Loading…') : t('Open conversation')}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
