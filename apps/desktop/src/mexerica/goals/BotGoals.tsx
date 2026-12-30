import { useCurrentUser } from '../../hooks/useCurrentUser'

import { GoalsPanel } from './GoalsPanel'

export function BotGoals({
  teamId,
  bot,
  title,
  onOpen,
}: {
  teamId: string
  bot: string
  title: string
  onOpen: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id

  return userId ? (
    <GoalsPanel
      teamId={teamId}
      userId={userId}
      sessionId={bot}
      sessions={[{ sessionId: bot, title }]}
      onOpen={onOpen}
    />
  ) : null
}
