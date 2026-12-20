import { googleLinkApi } from '../google-link-api.ts'

import type { CatalogPageQuery } from './pages-contract.ts'

/** Team connections and share requests (MEP-96), spread into the app API. */
export const teamConnectionApi = {
  ...googleLinkApi,
  atlasCatalogPage: (query: CatalogPageQuery) => window.api.atlasCatalogPage(query),
  atlasCatalogCounts: (query: CatalogPageQuery) => window.api.atlasCatalogCounts(query),
  atlasTeamConnections: (teamId: string) => window.api.atlasTeamConnections(teamId),
  atlasStartTeamConnection: (teamId: string, toolkit: string, reconnect?: string) =>
    window.api.atlasStartTeamConnection(teamId, toolkit, reconnect),
  atlasSetTeamConnectionMembers: (
    teamId: string,
    id: string,
    memberAllowList: string[],
    listRevision: number,
  ) => window.api.atlasSetTeamConnectionMembers(teamId, id, memberAllowList, listRevision),
  atlasRemoveTeamConnection: (teamId: string, id: string) =>
    window.api.atlasRemoveTeamConnection(teamId, id),
  atlasGithubAppReady: (teamId: string) => window.api.atlasGithubAppReady(teamId),
  atlasShareRequests: (teamId: string) => window.api.atlasShareRequests(teamId),
  atlasRequestShare: (teamId: string, id: string) => window.api.atlasRequestShare(teamId, id),
  atlasApproveShare: (teamId: string, connectionId: string, revision: number, name?: string) =>
    window.api.atlasApproveShare(teamId, connectionId, revision, name),
  atlasDeclineShare: (teamId: string, connectionId: string) =>
    window.api.atlasDeclineShare(teamId, connectionId),
  atlasUnshareConnection: (teamId: string, connectionId: string) =>
    window.api.atlasUnshareConnection(teamId, connectionId),
}
