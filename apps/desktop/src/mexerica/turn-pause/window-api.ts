import type {
  AwayBot,
  ChatTurnPause,
  PauseAction,
  PauseActionResult,
  TurnPause,
  TurnPauseCapabilities,
} from '../../../shared/mexerica/turn-pause'

/** The window calls for a paused turn (MEP-1574), asked of main, which holds the sign-in. */
export type TurnPauseWindowApi = {
  mexericaTurnPauseCapabilities(): Promise<TurnPauseCapabilities>
  mexericaTurnPause(sessionId: string, teamId?: string): Promise<TurnPause | null>
  mexericaChatTurnPauses(chatId: string, teamId?: string): Promise<(ChatTurnPause | AwayBot)[]>
  mexericaAnswerTurnPause(
    sessionId: string,
    pauseId: string,
    action: PauseAction,
    teamId?: string,
    targetSessionId?: string,
  ): Promise<PauseActionResult>
}
