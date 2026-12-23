// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { Monitor, Pencil, X } from 'lucide-react'
import { Suspense, lazy, useState } from 'react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { InterviewButton } from '../../mexerica/bot-interview/InterviewEntry'
import { showDesktopOpenError } from '../../mexerica/desktop-permission-toast'
import { AgentAvatar } from '../agent/AgentAvatar'
import { AgentProviderIcon } from '../agent/panel/icons'
import { sectionClass } from '../agent/summary/ChatSummaryRows'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'

import type { AgentFace } from '../../api/agent-types'
import type { RuntimeControl } from '../agent/panel/RuntimeSelector'

const EditBotDialog = lazy(() =>
  import('../agent/EditBotDialog').then((m) => ({ default: m.EditBotDialog })),
)

/** The Bot itself, first in its chat's details: who it is, and its Task and Desktop. */
export function BotDetailsCard({
  teamId,
  bot,
  title,
  agent,
  loading = false,
  owned,
  onOpenTask,
  canOpenDesktop,
  onEdited,
  runtime,
  onClose,
}: {
  teamId: string
  bot: string
  title: string
  agent?: AgentFace
  loading?: boolean
  owned: boolean
  onOpenTask?: () => void
  canOpenDesktop: boolean
  onEdited: () => void
  /** Starts this message to the Bot in the chat's composer. */
  /** The owner's control of the Bot's runtime, changed in Edit Bot. */
  runtime?: RuntimeControl
  /** Hides the details; the chat's heading opens them again. */
  onClose?: () => void
}) {
  const [editing, setEditing] = useState(false)

  if (loading)
    return (
      <section
        aria-busy="true"
        className={clsx(sectionClass, 'flex flex-col items-center gap-3 pt-5')}
      >
        <span className="size-14 rounded-full bg-state-hover" />
        <span className="h-4 w-24 rounded bg-state-hover" />
      </section>
    )

  return (
    <section
      aria-label={title}
      className={clsx(sectionClass, 'relative flex flex-col items-center pt-5 text-center')}
    >
      {(owned || onClose) && (
        <div className="absolute top-2 right-2 flex items-center gap-0.5">
          {owned && (
            <IconButton label={t('Edit Bot')} icon={<Pencil />} onClick={() => setEditing(true)} />
          )}
          {onClose && (
            <IconButton label={t('Close')} shortcut="mod+i" icon={<X />} onClick={onClose} />
          )}
        </div>
      )}
      <AgentAvatar agentId={bot} avatar={agent?.avatar} provider={agent?.provider} size={56} />
      <p className="mt-2.5 max-w-full truncate px-16 text-[15px] font-semibold text-main">
        {title}
      </p>
      {(owned || onOpenTask !== undefined || canOpenDesktop) && (
        <div className="mt-3 flex flex-wrap justify-center gap-2 empty:hidden">
          {owned && <InterviewButton teamId={teamId} sessionId={bot} name={title} />}
          {onOpenTask && (
            <Button variant="secondary" size="sm" title={t('Open session')} onClick={onOpenTask}>
              <AgentProviderIcon provider={agent?.provider} className="size-3.5" />
              {t('Task')}
            </Button>
          )}
          {canOpenDesktop && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void openSessionDesktop(teamId, bot, api.openSessionDesktop).catch(
                  showDesktopOpenError,
                )
              }}
            >
              <Monitor className="size-3.5" />
              {t('Desktop')}
            </Button>
          )}
        </div>
      )}
      {editing && (
        <Suspense fallback={null}>
          <EditBotDialog
            sessionId={bot}
            teamId={teamId}
            title={title}
            runtime={runtime}
            onClose={() => {
              setEditing(false)
              onEdited()
            }}
          />
        </Suspense>
      )}
    </section>
  )
}
