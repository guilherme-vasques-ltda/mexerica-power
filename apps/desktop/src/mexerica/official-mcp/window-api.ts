import type { BotAccessChoice } from '../../../shared/mexerica/bot-access'
import type {
  MediaResult,
  PrivateMedia,
  OfficialMcpAccessReview,
  OfficialMcpConnection,
  OfficialMcpProvider,
  OfficialMcpReturn,
} from '../../../shared/mexerica/official-mcp'

/** Which account a sign-in is for: another one, or one of the person's again (by id). */
export type OfficialMcpSignInTarget =
  { add: true; bots?: BotAccessChoice } | { connection: string; privateMedia?: true }

/** The official connectors' calls on the window API; the sign-in itself runs in main. */
export type OfficialMcpWindowApi = {
  mexericaTitanosMedia(input: PrivateMedia): Promise<MediaResult>
  mexericaOfficialMcpList(teamId: string): Promise<OfficialMcpProvider[] | null>
  mexericaStartOfficialMcp(
    teamId: string,
    provider: string,
    acceptBroad?: boolean,
    target?: OfficialMcpSignInTarget,
  ): Promise<void>
  mexericaDisconnectOfficialMcp(teamId: string, provider: string): Promise<{ revoked: boolean }>
  mexericaDisconnectOfficialMcpAccount(
    teamId: string,
    provider: string,
    connection: string,
  ): Promise<{ revoked: boolean }>
  mexericaRenameOfficialMcp(
    teamId: string,
    provider: string,
    connection: string,
    name: string | null,
  ): Promise<OfficialMcpConnection>
  mexericaSaveOfficialMcpAccessReview(
    teamId: string,
    provider: string,
    connection: string,
    review: OfficialMcpAccessReview,
  ): Promise<OfficialMcpConnection>
  mexericaSetOfficialMcpBot(
    teamId: string,
    provider: string,
    connection: string,
    botId: string,
    allowed: boolean,
  ): Promise<OfficialMcpConnection>
  mexericaSetOfficialMcpNewBots(
    teamId: string,
    provider: string,
    connection: string,
    allowed: boolean,
  ): Promise<OfficialMcpConnection>
  onOfficialMcpDeepLink(cb: (payload: OfficialMcpReturn) => void): () => void
}
