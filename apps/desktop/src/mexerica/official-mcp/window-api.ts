import type { OfficialMcpProvider, OfficialMcpReturn } from '../../../shared/mexerica/official-mcp'

/** The official connectors' calls on the window API; the sign-in itself runs in main. */
export type OfficialMcpWindowApi = {
  mexericaOfficialMcpList(teamId: string): Promise<OfficialMcpProvider[] | null>
  mexericaStartOfficialMcp(teamId: string, provider: string, acceptBroad?: boolean): Promise<void>
  mexericaDisconnectOfficialMcp(teamId: string, provider: string): Promise<{ revoked: boolean }>
  onOfficialMcpDeepLink(cb: (payload: OfficialMcpReturn) => void): () => void
}
