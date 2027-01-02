import { Clapperboard } from 'lucide-react'
import { useState } from 'react'

import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { useBotPackages, useInstalledBots } from '../bot-packages/use-bot-packages'

import { MotionPanel } from './MotionPanel'

import type { AgentPersistedMessage } from '../../api'
import type { VisualizePromptActions } from '../../components/agent/visualize/visualizePromptContext'

export function useMotionDock({
  teamId,
  userId,
  channelId,
  bot,
  messages,
  actions,
  visible,
}: {
  teamId: string
  userId: string
  channelId: string
  bot?: string
  messages: AgentPersistedMessage[]
  actions: VisualizePromptActions | null
  visible: boolean
}) {
  const offered = useBotPackages().some((item) => item.id === 'mexerica-motion')
  const installed = useInstalledBots(teamId, 'mexerica-motion', Boolean(offered && bot && actions))
  const scope = JSON.stringify([teamId, userId, channelId, bot])
  const [dock, setDock] = useState<{ scope: string; open: boolean; selected?: string }>()
  const enabled = offered && bot && actions && installed.some((entry) => entry.botId === bot)

  if (dock && (scope !== dock.scope || !enabled)) setDock(undefined)
  if (!enabled) return {}
  const open = dock?.scope === scope && dock.open
  const close = () => setDock({ scope, open: false })

  return {
    context: { bot, review: (selected: string) => setDock({ scope, open: true, selected }) },
    trigger: (
      <IconButton
        data-motion-toggle=""
        icon={<Clapperboard aria-hidden />}
        label={t('Video studio')}
        className="titlebar-no-drag aria-pressed:bg-state-selected aria-pressed:text-main"
        aria-pressed={open}
        aria-expanded={open}
        onClick={() => setDock({ scope, open: !open })}
      />
    ),
    panel: dock?.scope === scope && (
      <MotionPanel
        key={scope}
        scope={scope}
        selected={dock.selected}
        clearSelection={() => setDock({ scope, open: true })}
        bot={bot}
        messages={messages}
        insert={actions.insert}
        active={visible && open}
        close={close}
      />
    ),
  }
}
