import type { BoxAccountsWindowApi } from '../box-accounts/window-api'
import type { GoogleCalendarWindowApi } from '../agendas/window-api'
import type { CalendlyWindowApi } from '../calendly/window-api'
import type { LinearWindowApi } from '../linear/window-api'
import type { OfficialMcpWindowApi } from '../official-mcp/window-api'
import type { OttoWindowApi } from '../otto/window-api'
import type { TodoistWindowApi } from '../todoist/window-api'
import type {
  BotAccessChoice,
  BotAccessView,
  BotsToConfirm,
} from '../../../shared/mexerica/bot-access'
import type {
  CatalogCapabilities,
  CatalogConnection,
  CatalogConnectionResult,
  CatalogPage,
  CatalogProject,
  CatalogWaitingChoice,
} from './contract'
import type { CatalogCounts, CatalogPageQuery } from './pages-contract'

export type { CatalogPageQuery } from './pages-contract'

export type ConnectorProbe = {
  teamId: string
  sessionId: string
  id: string
  provider: 'mcp' | 'mexerica_plugins'
}

export type CatalogWindowApi = {
  mexericaProbeConnector(args: ConnectorProbe): Promise<{ status: string; toolkit?: string }>
  atlasCatalogCapabilities(): Promise<CatalogCapabilities>
  atlasCatalogServices(query: {
    q?: string
    cursor?: string
    team?: string
    all?: true
  }): Promise<CatalogPage>
  atlasCatalogPage(query: CatalogPageQuery): Promise<CatalogPage>
  atlasCatalogCounts(query: CatalogPageQuery): Promise<CatalogCounts | null>
  atlasCatalogConnections(teamId: string): Promise<CatalogConnection[] | null>
  atlasStartCatalogConnection(
    teamId: string,
    toolkit: string,
    again?: string,
    bots?: BotAccessChoice,
  ): Promise<void>
  mexericaBotsToConfirm(teamId: string, id?: string): Promise<BotsToConfirm>
  mexericaBotAccess(teamId: string, id: string): Promise<BotAccessView>
  mexericaWriteBotAccess(
    teamId: string,
    id: string,
    choice: BotAccessChoice,
    revision: number,
  ): Promise<BotAccessView>
  atlasConnectCatalogInWindow(
    teamId: string,
    toolkit: string,
    reconnect?: string,
    space?: 'team',
  ): Promise<CatalogConnectionResult>
  atlasStartCatalogKeyConnection(
    teamId: string,
    toolkit: string,
    again?: string,
    bots?: BotAccessChoice,
  ): Promise<void>
  atlasRequestCatalogSetup(teamId: string, toolkit: string): Promise<void>
  atlasBindCatalogProject(teamId: string, id: string, project: CatalogProject): Promise<void>
  atlasCatalogConnectionAsNew(state: string): Promise<CatalogConnectionResult>
  atlasWaitingCatalogConnections(teamId: string): Promise<CatalogWaitingChoice[]>
  atlasForgetCatalogConnection(state: string): Promise<void>
  atlasRemoveCatalogConnection(teamId: string, id: string): Promise<void>
  onCatalogConnectionDeepLink(cb: (payload: CatalogConnectionResult) => void): () => void
} & OfficialMcpWindowApi &
  GoogleCalendarWindowApi &
  OttoWindowApi &
  BoxAccountsWindowApi &
  CalendlyWindowApi &
  TodoistWindowApi &
  LinearWindowApi
