import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { openInApp } from '../../app/workspace/openInApp'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { emptyNavigation, pageLocationForNavigation } from '../../lib/appRoutes'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { useBrowserComments } from '../../views/browser/useBrowserComments'
import { preparePageChat } from '../pages/preparePageChat'
import { PAGES_KEY } from '../pages/refreshPages'

import { choices, mark, previewFor, previewLink, readPreviewFile } from './reference'

import type { PageVersion } from './contract'
import type { Reference } from './reference'
import type { WebviewTag } from 'electron'
import type { RefObject } from 'react'

async function readChoices(ref: Reference) {
  const { teamId, botId, artifactId } = ref
  const [versions, capabilities] = await Promise.all([
    window.api.mexericaBotStorage(teamId, botId, { kind: 'pageVersions', artifactId }),
    window.api.mexericaStorageCapabilities(),
  ])
  if (!capabilities.botStorage) return null
  const publication = capabilities.pages
    ? await window.api.mexericaPages({ kind: 'publication', teamId, botId, artifactId })
    : null
  if (capabilities.pages && (!publication || publication.page?.shows === null)) return null
  return choices(ref, versions, publication?.page?.shows ?? null)
}

export function usePageComments(
  view: RefObject<WebviewTag | null>,
  teamId: string,
  url: string,
  onComment: Parameters<typeof useBrowserComments>[1],
) {
  const ref = useMemo(() => previewFor(teamId, url), [teamId, url])
  const query = useQuery(
    {
      queryKey: [
        ...queryKeys.team(teamId),
        PAGES_KEY,
        'comments',
        ref?.botId,
        ref?.artifactId,
        ref?.fileId,
      ],
      queryFn: () => readChoices(ref!),
      enabled: !!ref,
      retry: false,
      ...NOW,
    },
    queryClient,
  )
  const options = query.data
  const comments = useBrowserComments(
    view,
    onComment,
    ref
      ? async (picked, note, screenshot, current) => {
          const valid = () => current() && view.current?.getURL() === url
          if (!valid()) return false
          const bytes = await readPreviewFile(ref)
          const fresh = await query.refetch({ throwOnError: true })
          if (!valid()) return false
          if (
            !options ||
            !fresh.data ||
            options.latest.fileId !== fresh.data.latest.fileId ||
            options.published !== fresh.data.published
          ) {
            toast.error(t('Preview failed'), t('Try again.'))
            return false
          }
          return preparePageChat(
            ref,
            ref.title,
            bytes,
            (chatId) => {
              openInApp(
                pageLocationForNavigation(
                  emptyNavigation({ kind: 'team', teamId }, 'team.agent', {
                    agentSessionId: chatId,
                  }),
                ).href,
              )
            },
            { text: mark(ref, picked, note), screenshot, current: valid },
          )
        }
      : undefined,
  )

  const change = async (revision: PageVersion) => {
    if (!ref || comments.active) return
    try {
      const link = await previewLink(ref, revision)
      if (view.current?.getURL() === url) view.current.src = link
    } catch (error) {
      toast.apiError(t('Could not open in browser'), error, { fallback: t('Try again.') })
    }
  }
  const toolbar = ref && (
    <div className="flex flex-wrap items-center gap-2 bg-surface-panel px-3 py-1 text-xs text-secondary">
      <span>
        {t('Preview')} · {t('Version {version}', { version: String(ref.version) })}
      </span>
      {query.isError || options === null ? (
        <>
          <span>{t('Preview unavailable')}</span>
          <Button variant="ghost" size="xs" onClick={() => void query.refetch()}>
            {t('Try again')}
          </Button>
        </>
      ) : options ? (
        <RevisionButtons
          revision={ref.version}
          options={options}
          disabled={comments.active}
          change={(next) => void change(next)}
        />
      ) : (
        t('Loading…')
      )}
    </div>
  )
  return {
    ...comments,
    toolbar,
    version: ref?.version,
    available: ref
      ? !!options && !query.isError
      : !!onComment && !url.includes('/mexerica-storage/objects/'),
  }
}

export function RevisionButtons({
  revision,
  options,
  disabled,
  change,
}: {
  revision: number
  options: NonNullable<ReturnType<typeof choices>>
  disabled: boolean
  change: (next: PageVersion) => void
}) {
  const button = (label: string, version: number, next?: PageVersion) => (
    <Button
      size="xs"
      variant={revision === version ? 'ghost' : 'secondary'}
      disabled={disabled || !next || revision === version}
      onClick={() => next && change(next)}
    >
      {label} · {t('Version {version}', { version: String(version) })}
    </Button>
  )
  return (
    <>
      {options.published !== null &&
        button(t('Published on the web'), options.published, options.online)}
      {button(t('Latest Revision'), options.latest.version, options.latest)}
    </>
  )
}
