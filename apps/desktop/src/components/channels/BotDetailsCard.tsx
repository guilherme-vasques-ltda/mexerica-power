// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BriefcaseBusiness, Monitor, Pencil, X } from 'lucide-react'

import { api } from '../../api'
import { openSessionDesktop } from '../../app/workspace/openSessionDesktop'
import { t } from '../../i18n'
import { InterviewButton } from '../../mexerica/bot-interview/InterviewEntry'
import { openBotEditor } from '../../mexerica/bot-settings/openBotEditor'
import { showDesktopOpenError } from '../../mexerica/desktop-permission-toast'
import { AgentAvatar } from '../agent/AgentAvatar'
import { PresenceTag } from '../agent/PresenceTag'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'

import type { AgentFace } from '../../api/agent-types'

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
  /** Hides the details; the chat's heading opens them again. */
  onClose?: () => void
}) {
  return (
    <section
      aria-label={title || t('Bot details')}
      aria-busy={loading}
      className="min-w-0 px-1 py-2"
    >
      <div className="flex items-center gap-2">
        {loading ? (
          <>
            <span className="size-14 shrink-0 rounded-full bg-state-hover" />
            <span className="me-auto h-4 w-24 rounded bg-state-hover" />
          </>
        ) : (
          <>
            <AgentAvatar
              agentId={bot}
              avatar={agent?.avatar}
              avatarBackground={agent?.avatarBackground}
              provider={agent?.provider}
              size={56}
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-[18px] font-semibold text-main [overflow-wrap:anywhere]">
                <bdi>{title}</bdi>
              </h2>
              <div className="flex flex-wrap items-center text-[12px] text-secondary">
                {agent?.presence && <PresenceTag presence={agent.presence} />}
                {owned && (
                  <button
                    type="button"
                    className="rounded px-1.5 py-1 text-link hover:underline focus-visible:ring-1 focus-visible:ring-line-focus"
                    onClick={(event) => openBotEditor(bot, 'instructions', event.currentTarget)}
                  >
                    {t('Instructions')}
                  </button>
                )}
              </div>
            </div>
            {owned && (
              <IconButton
                label={t('Edit Bot')}
                icon={<Pencil />}
                onClick={(event) => openBotEditor(bot, undefined, event.currentTarget)}
              />
            )}
          </>
        )}
        {onClose && (
          <IconButton label={t('Close')} shortcut="mod+i" icon={<X />} onClick={onClose} />
        )}
      </div>
      {!loading && (owned || onOpenTask !== undefined || canOpenDesktop) && (
        <div className="mt-3 flex flex-wrap gap-1.5 empty:hidden [&>button]:grow">
          {owned && <InterviewButton teamId={teamId} sessionId={bot} name={title} />}
          {onOpenTask && (
            <Button variant="secondary" size="sm" title={t('Open session')} onClick={onOpenTask}>
              <BriefcaseBusiness aria-hidden className="size-3.5" />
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
    </section>
  )
}
