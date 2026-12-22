import { useChatTurnPauses } from './state'
import { TurnPauseCard } from './TurnPauseCard'

/** Above the composer of a Bot's chat or a group: one card per Bot whose turn there is paused. */
export function ChatTurnPauseSlot({
  teamId,
  chatId,
  group,
  visible,
  revision,
}: {
  teamId: string
  chatId: string
  group: boolean
  visible: boolean
  revision: string
}) {
  const { pauses, capabilities, key, settled } = useChatTurnPauses(chatId, teamId, {
    visible,
    revision,
  })

  if (pauses.length === 0) return null

  return (
    <div className="max-h-[340px] overflow-y-auto scrollbar-thin">
      {pauses.map((pause) => (
        <TurnPauseCard
          key={pause.id}
          pause={pause}
          capabilities={capabilities}
          sessionId={pause.sessionId}
          teamId={teamId}
          queryKey={key}
          botName={group ? pause.botName : undefined}
          canDecide={pause.canDecide}
          onSettled={() => {
            settled(pause.id)
          }}
        />
      ))}
    </div>
  )
}
