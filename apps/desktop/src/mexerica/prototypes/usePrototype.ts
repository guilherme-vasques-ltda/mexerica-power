import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { payloadOf } from '../chat/tool-payload'
import { useStorageCapabilities } from '../files/use-bot-files'
import { deviceOff, toastDeviceOff } from '../files/use-storage-place'

import type { ArtifactPayload } from '../../components/agent/artifacts/artifactPayload'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

type Page = Pick<ArtifactPayload, 'artifactId' | 'title' | 'content'>

/** The Bot whose Drive the server kept this page in, said in the tool's own result. */
export function prototypeBot(output: unknown): string | null {
  const drive = payloadOf(output)?.drive as { botId?: unknown } | undefined

  return typeof drive?.botId === 'string' ? drive.botId : null
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))

  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * A Bot's page as its Drive holds it now. The version is found by its content: the chat numbers
 * the calls it shows, and the Drive does not keep the same page twice.
 */
export function usePrototype(
  teamId: string | undefined,
  botId: string | null,
  toolCallId: string,
  page: Page,
  onOpen: OpenLink | undefined,
) {
  const enabled = useStorageCapabilities().botStorage && Boolean(teamId && botId)
  const queryKey = [...queryKeys.team(teamId ?? ''), 'mexerica-prototype', botId, toolCallId]
  const kept = useQuery(
    {
      queryKey,
      queryFn: async () => {
        const [hash, versions] = await Promise.all([
          sha256(page.content),
          window.api.mexericaBotStorage(teamId, botId!, {
            kind: 'pageVersions',
            artifactId: page.artifactId,
          }),
        ])

        return versions.findLast((version) => version.sha256 === hash)?.version ?? null
      },
      enabled,
      retry: false,
    },
    queryClient,
  )
  const save = useMutation(
    {
      mutationFn: () =>
        window.api.mexericaBotStorage(teamId, botId!, {
          kind: 'savePage',
          artifactId: page.artifactId,
          title: page.title,
          content: page.content,
        }),
      onError: (error) =>
        deviceOff(error)
          ? toastDeviceOff()
          : toast.apiError(t('Could not save to Drive'), error, { fallback: t('Try again.') }),
      onSettled: () => queryClient.invalidateQueries({ queryKey }),
    },
    queryClient,
  )
  const version = kept.data

  return {
    saved: typeof version === 'number',
    version: version ?? null,
    /** The Drive answered and does not hold this page. */
    missing: version === null,
    saving: save.isPending,
    save: () => save.mutate(),
    /** Shows the saved page in the built-in browser; nothing is published. */
    open: async () => {
      try {
        const url = await window.api.mexericaBotPageLink(teamId, botId!, page.artifactId, version!)

        if (!onOpen?.(url, false)) toast.error(t('Could not open in browser'))
      } catch (error) {
        if (deviceOff(error)) toastDeviceOff()
        else toast.apiError(t('Could not open in browser'), error, { fallback: t('Try again.') })
      }
    },
  }
}
