import { queryOptions } from '@tanstack/react-query'

import { queryKeys } from '../../lib/query/keys'

import type { ChatImageScope } from '../../../shared/mexerica/chat-images'

/** The saved images of one conversation and the connections that can make them, read over local IPC. */
export function chatImageCatalogQuery(scope: ChatImageScope) {
  return queryOptions({
    queryKey: queryKeys.chatImages(scope.teamId, scope.sessionId),
    queryFn: () => window.api.imageStudioList(scope),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function chatImageStudioAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.api?.imageStudioList === 'function'
}
