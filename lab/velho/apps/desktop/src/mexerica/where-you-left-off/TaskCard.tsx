import { useWorkPlan } from '../bot-plan/useWorkPlan'
import { filesOf, turnsVersion, useTurns } from '../chat/checkpoints/useCheckpoints'

import { WhereYouLeftOffCard } from './WhereYouLeftOffCard'

import type { Tab } from '../../components/agent/panel/model'
import type { WhereYouLeftOffFacts } from './WhereYouLeftOffCard'

/** Reads the files and the steps only while there is a card to put them in. */
export function TaskCard({
  tab,
  teamId,
  since,
  ...card
}: Omit<WhereYouLeftOffFacts, 'replies' | 'files' | 'steps' | 'pulls'> & {
  tab: Tab
  teamId: string
  since: number
}) {
  const turns = useTurns(tab.readOnly ? undefined : tab.sessionId, turnsVersion(tab))
  const plan = useWorkPlan(teamId, tab.sessionId, false)
  const files = turns
    .filter((turn) => !turn.undone && turn.endedAt > since)
    .reduce((total, turn) => total + filesOf(turn), 0)
  const planned = plan?.message?.id
  const at = tab.messages.find(({ id }) => id === planned)?.createdAt ?? 0
  const fresh = plan && planned && !plan.running && card.brief.fresh.includes(planned)

  return (
    <WhereYouLeftOffCard
      {...card}
      replies
      files={files}
      pulls={{ teamId, sessionId: tab.sessionId, since }}
      steps={fresh ? { items: plan.items, partial: plan.partial, at } : undefined}
    />
  )
}
