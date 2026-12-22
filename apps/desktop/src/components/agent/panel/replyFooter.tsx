import { PlannedLine } from '../../../mexerica/bot-plan/PlannedLine'
import { endedTurnPlan } from '../../../mexerica/bot-plan/read'
import { ChangesCard } from '../../../mexerica/chat/checkpoints'

import type { Message, Tab } from './model'

/** Under an answer: what it changed in the files, and the checklist its turn ended with. */
export function ReplyFooter({
  tab,
  message,
  all,
  live,
}: {
  tab: Tab
  message: Message
  all: readonly Message[]
  live: boolean
}) {
  const plan = live ? null : endedTurnPlan(all, message.id)

  return (
    <>
      <ChangesCard tab={tab} message={message} />
      {plan && (
        <div className="mt-2">
          <PlannedLine items={plan} />
        </div>
      )}
    </>
  )
}
