import type {
  ElicitationCardView,
  ElicitationDecisionPayload,
  ElicitationRespondResult,
  ExpandedMcpPrompt,
  McpPromptsResponse,
} from '../../../shared/mexerica/mcp-extras'

export type McpExtrasWindowApi = {
  mexericaListMcpElicitations(
    sessionId: string,
    teamId: string,
  ): Promise<ElicitationCardView[] | null>
  mexericaRespondMcpElicitation(
    sessionId: string,
    teamId: string,
    elicitationId: string,
    payload: ElicitationDecisionPayload,
  ): Promise<ElicitationRespondResult>
  mexericaOpenElicitationUrl(url: string): Promise<void>
  mexericaListMcpPrompts(sessionId: string, teamId: string): Promise<McpPromptsResponse | null>
  mexericaGetMcpPrompt(
    sessionId: string,
    teamId: string,
    serverId: string,
    promptName: string,
    args: Record<string, string>,
  ): Promise<ExpandedMcpPrompt>
}
