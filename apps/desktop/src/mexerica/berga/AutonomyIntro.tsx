import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { t } from '../../i18n'

import type { AgentConversation } from '../../api'

export type Faces = AgentConversation[] | undefined

/** A Bot's face as the sidebar lists it; nothing while the list is unknown or lacks it. */
export function BotFace({ bot }: { bot: AgentConversation | undefined }) {
  if (!bot) return null

  return (
    <AgentAvatar
      agentId={bot.sessionId}
      avatar={bot.avatar}
      avatarBackground={bot.avatarBackground}
      provider={bot.agentRuntime}
      size={20}
      showBadge={false}
    />
  )
}

/** What automatic approvals are, in plain words, and an example while there are none. */
export function AutonomyIntro({
  empty,
  uses,
  days,
}: {
  empty: boolean
  uses: number
  days: number
}) {
  return (
    <>
      <p className="text-[12.5px] text-secondary">
        {t(
          'When you approve the same request from a Bot five times in a row, I offer to approve the next identical ones for you. Nothing turns on without your OK, and you can turn it off here at any time.',
        )}
      </p>
      {empty && (
        <div className="space-y-1 rounded-lg bg-surface-sunken p-3 text-[12.5px]">
          <p className="font-medium text-primary">
            {t('No learned approval rules are active yet.')}
          </p>
          <p className="text-secondary">
            {t(
              'Example: a Bot asks to pass the same task, with the same title and instructions, to another Bot, and you approve it five times in a row. The offer then appears here. Only that exact request is approved for you, up to {uses} times in {days} days.',
              { uses, days },
            )}
          </p>
        </div>
      )}
    </>
  )
}
