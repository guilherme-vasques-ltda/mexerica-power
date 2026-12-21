import { ipcRenderer } from 'electron'

import type { PublicSearchRequest, PublicSearchScope } from '../../shared/mexerica/public-search.ts'

/** The public search, asked of main, which holds the sign-in and the proven offer. */
export const publicSearchPreloadApi = {
  mexericaPublicSearchAvailable: (scope: PublicSearchScope) =>
    ipcRenderer.invoke('mexerica:publicSearchAvailable', scope),
  mexericaPublicSearchPreview: (scope: PublicSearchScope, request: PublicSearchRequest) =>
    ipcRenderer.invoke('mexerica:publicSearchPreview', scope, request),
  mexericaPublicSearchConfirm: (
    scope: PublicSearchScope,
    request: PublicSearchRequest,
    offerId: string,
  ) => ipcRenderer.invoke('mexerica:publicSearchConfirm', scope, request, offerId),
}
