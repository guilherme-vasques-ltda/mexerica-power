import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { exportArtifact } from '../../components/agent/artifacts/artifactExport'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useStorageCapabilities } from '../files/use-bot-files'

import { PAGES_KEY, refreshPages } from './refreshPages'

import type { OnlinePage, PageOrigin, PublishInput } from '../../../shared/mexerica/pages'
import type { ArtifactVersion } from '../../components/agent/artifacts/artifactPayload'

/** What the pages service takes, in bytes. */
const MAX_BYTES = 2_000_000

/** What the person is asked to confirm: the exact file, ready to go. */
export type ReadyPage = { input: PublishInput; page: OnlinePage | null; missing: string[] }

/** The live page made from one page of a Bot, and the way to publish `artifact` there. */
export function usePublication(
  origin: PageOrigin | null,
  driveVersion: number | null,
  artifact: ArtifactVersion,
) {
  const [preparing, setPreparing] = useState(false)
  const [ready, setReady] = useState<ReadyPage | null>(null)
  const queryKey = [
    ...queryKeys.team(origin?.teamId ?? ''),
    PAGES_KEY,
    origin?.botId,
    origin?.artifactId,
  ]
  const { data } = useQuery(
    {
      queryKey,
      queryFn: () => window.api.mexericaPages({ kind: 'publication', ...origin! }),
      enabled: useStorageCapabilities().pages === true && Boolean(origin && driveVersion),
      retry: false,
    },
    queryClient,
  )
  const page = data?.page ?? null

  return {
    /** Null until the server says it publishes pages. */
    publication: data ?? null,
    outdated: page !== null && page.shows !== driveVersion,
    refresh: refreshPages,
    preparing,
    prepare: async () => {
      setPreparing(true)
      try {
        const file = await exportArtifact(artifact)

        if (new TextEncoder().encode(file.content).byteLength > MAX_BYTES) {
          toast.error(t('This page is too large to publish'))

          return
        }
        setReady({
          input: {
            version: driveVersion!,
            html: file.content,
            requestId: crypto.randomUUID(),
            ...(page ? { replaces: { id: page.id, version: page.version } } : {}),
          },
          page,
          missing: file.missing,
        })
      } catch (error) {
        toast.apiError(t('Could not publish the page'), error, { fallback: t('Try again.') })
      } finally {
        setPreparing(false)
      }
    },
    ready,
    cancel: () => setReady(null),
    confirm: async () => {
      try {
        await window.api.mexericaPages({ kind: 'publish', ...origin!, ...ready!.input })
      } finally {
        await refreshPages()
      }
    },
  }
}
