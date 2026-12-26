import { useMutation, useQuery } from '@tanstack/react-query'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { payloadOf } from '../chat/tool-payload'
import { useStorageCapabilities } from '../files/use-bot-files'
import { deviceOff, toastDeviceOff } from '../files/use-storage-place'

import { previewLink, savedRevision, sha256 } from './reference'

import type { ArtifactPayload } from '../../components/agent/artifacts/artifactPayload'
import type { OpenLink } from '../../components/agent/panel/LocalUrlChip'

type Page = Pick<ArtifactPayload, 'artifactId' | 'title' | 'content'>

/** The Bot whose Drive the server kept this page in, said in the tool's own result. */
export function prototypeBot(output: unknown): string | null {
  const drive = payloadOf(output)?.drive as { botId?: unknown } | undefined

  return typeof drive?.botId === 'string' ? drive.botId : null
}

/**
 * Bind a card to its Drive receipt. Legacy cards with ambiguous HTML open beside the chat.
 */
export function usePrototype(
  teamId: string | undefined,
  botId: string | null,
  toolCallId: string,
  page: Page,
  onOpen: OpenLink | undefined,
  output: unknown,
) {
  const receipt = payloadOf(output)?.drive as { version?: number; fileId?: string } | undefined
  const enabled = useStorageCapabilities().botStorage && Boolean(teamId && botId)
  const queryKey = [
    ...queryKeys.team(teamId ?? ''),
    'mexerica-prototype',
    botId,
    page.artifactId,
    toolCallId,
    receipt?.version,
    receipt?.fileId,
  ]
  const kept = useQuery(
    {
      queryKey,
      queryFn: async () => {
        const [hash, versions] = await Promise.all([
          sha256(new TextEncoder().encode(page.content).buffer),
          window.api.mexericaBotStorage(teamId, botId!, {
            kind: 'pageVersions',
            artifactId: page.artifactId,
          }),
        ])

        const revision = savedRevision(versions, hash, receipt)

        return {
          revision,
          missing: !revision && !receipt?.fileId && !versions.some((v) => v.sha256 === hash),
        }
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
  const version = kept.data?.revision?.version

  return {
    saved: typeof version === 'number',
    version: version ?? null,
    /** The Drive answered and does not hold this page. */
    missing: kept.data?.missing === true,
    saving: save.isPending,
    save: () => save.mutate(),
    /** Shows the saved page in the built-in browser; nothing is published. */
    open: async () => {
      try {
        const url = await previewLink(
          { teamId: teamId!, botId: botId!, artifactId: page.artifactId, title: page.title },
          kept.data!.revision!,
        )

        if (!onOpen?.(url, false)) toast.error(t('Could not open in browser'))
      } catch (error) {
        if (deviceOff(error)) toastDeviceOff()
        else toast.apiError(t('Could not open in browser'), error, { fallback: t('Try again.') })
      }
    },
  }
}
