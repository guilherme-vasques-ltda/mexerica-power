import { Gamepad2 } from 'lucide-react'
import { createContext, useContext, useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { t } from '../../i18n'
import { useBotPackages, useInstalledBots } from '../bot-packages/use-bot-packages'
import { PanelErrorBoundary } from '../error-recovery/PanelErrorBoundary'

import { GamePanel } from './GamePanel'
import { gameOffer } from './project'

import type { Proposal } from './project'
import type { AgentPersistedMessage } from '../../api'
import type { VisualizePromptActions } from '../../components/agent/visualize/visualizePromptContext'

export const GameChat = createContext<
  { bot: string; review: (value: Proposal) => void } | undefined
>(undefined)

export function useGamePost(message: AgentPersistedMessage, text: string) {
  const context = useContext(GameChat)
  const item = context && gameOffer(message, context.bot, text)

  if (!item) return null
  const { proposal, block } = item

  return {
    text:
      text.replace(block, '\n').trim() ||
      ('version' in proposal ? proposal.title : t('Proposed changes')),
    offer: (
      <Button
        className="mt-2"
        size="sm"
        variant="secondary"
        onClick={() => context.review(proposal)}
      >
        <Gamepad2 size={16} />
        {t('Game studio')}
      </Button>
    ),
  }
}

export function useGames(
  teamId: string,
  userId: string,
  channelId: string,
  bot: string | undefined,
  actions: VisualizePromptActions | null,
  visible: boolean,
) {
  const offered = useBotPackages().some((item) => item.id === 'mexerica-games')
  const installed = useInstalledBots(teamId, 'mexerica-games', Boolean(offered && bot && actions))
  const scope = JSON.stringify([teamId, userId, channelId, bot])
  const [dock, setDock] = useState<{ scope: string; proposal?: Proposal; revision: number }>()
  const enabled = offered && bot && actions && installed.some((item) => item.botId === bot)

  if (dock && (!enabled || dock.scope !== scope)) setDock(undefined)
  if (!enabled) return {}
  const open = dock?.scope === scope
  const close = () => setDock(undefined)
  const review = (proposal?: Proposal) =>
    setDock({ scope, proposal, revision: (dock?.revision ?? 0) + 1 })

  return {
    context: { bot, review },
    trigger: (
      <IconButton
        icon={<Gamepad2 aria-hidden />}
        label={t('Game studio')}
        aria-pressed={open}
        aria-expanded={open}
        className="titlebar-no-drag aria-pressed:bg-state-selected aria-pressed:text-main"
        onClick={() => (open ? close() : review())}
      />
    ),
    panel: open && visible && (
      <PanelErrorBoundary panel="games" onClose={close}>
        <GamePanel
          key={dock.revision}
          scope={scope}
          proposal={dock.proposal}
          close={close}
          insert={actions.insert}
        />
      </PanelErrorBoundary>
    ),
  }
}
