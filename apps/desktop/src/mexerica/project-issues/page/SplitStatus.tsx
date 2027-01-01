// What the split is doing, or why it has nothing to show.
import { LoaderCircle } from 'lucide-react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { t } from '../../../i18n'
import { useBoard } from '../context'

import type { SplitPhase } from './useSplit'

const sentences = (): Record<SplitPhase, string> => ({
  thinking: t('Reading the issue…'),
  review: t('I read the issue and suggest these parts. Untick what you do not want.'),
  empty: t('I found nothing useful to split here.'),
  unsupported: t(
    'None of your AIs can suggest this. Connect Claude Code or your own model key to Mexerica, or create the sub-issues by hand.',
  ),
  limit: t('You reached today’s limit of suggestions. You can still create sub-issues by hand.'),
  busy: t('This issue is already being split. Try again in a moment.'),
  failed: t('No suggestion could be made.'),
})

export function SplitStatus({ phase, botId }: { phase: SplitPhase; botId: string | undefined }) {
  const { bots } = useBoard()

  return (
    <div role="status" className="flex items-center gap-2.5 py-2 text-[13.5px] text-main">
      {botId && <AgentAvatar agentId={botId} {...bots.get(botId)} size={30} showBadge={false} />}
      {phase === 'thinking' && (
        <LoaderCircle
          className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
          aria-hidden
        />
      )}
      <span className="min-w-0 flex-1">{sentences()[phase]}</span>
    </div>
  )
}
