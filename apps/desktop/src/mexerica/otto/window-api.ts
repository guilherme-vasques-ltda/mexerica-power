import type { OttoAccount, OttoScheduledPost, OttoState } from '../../../shared/mexerica/otto'

/** The Otto calls on the window API; the key only passes through on its way to the server. */
export type OttoWindowApi = {
  mexericaOttoList(teamId: string): Promise<OttoState | null>
  mexericaOttoConnect(teamId: string, key: string, name?: string): Promise<OttoAccount>
  mexericaOttoRename(teamId: string, id: string, name: string): Promise<OttoAccount>
  mexericaOttoRefresh(teamId: string, id: string): Promise<OttoAccount>
  mexericaOttoSetBot(
    teamId: string,
    id: string,
    botId: string,
    allowed: boolean,
  ): Promise<OttoAccount>
  mexericaOttoDisconnect(teamId: string, id: string): Promise<void>
  mexericaOttoScheduled(teamId: string): Promise<OttoScheduledPost[]>
}
