import { useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { useUndrawable } from './useUndrawable'

/** Where an SVG file is read from: its record, not its link. */
export type SvgSource = {
  teamId: string
  groupId: string
  fileId: string
  channelId?: string
  sessionId?: string
}

const MAX_BYTES = 2 * 1024 * 1024

/** An SVG file's text, or none when it cannot be read or takes too long to draw. */
export function useSvgFile(source: SvgSource) {
  const { data, isPending } = useQuery(
    {
      queryKey: queryKeys.svgFile(source.teamId, source.groupId, source.fileId),
      staleTime: Infinity,
      queryFn: async () => {
        const bytes = await api.fileTransferReadOne({ ...source, maxBytes: MAX_BYTES })

        return bytes ? new TextDecoder().decode(bytes) : null
      },
    },
    queryClient,
  )
  const { undrawable, onStuck } = useUndrawable('svg', data ?? '')

  return { svg: data && !undrawable ? data : undefined, isPending, onStuck }
}
