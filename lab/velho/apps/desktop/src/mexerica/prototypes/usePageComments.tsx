import { useQuery } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { MAX_PAGE_MARKS, pageImagesFit } from '../../../shared/mexerica/review-images'
import { isConversationUnavailable } from '../../api/errors'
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

import { ReviewNotes } from './ReviewNotes'
import { RevisionButtons } from './RevisionButtons'
import { choices, mark, previewFor, previewLink, readPreviewFile } from './reference'

import type { PageMark } from './ReviewNotes'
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
  userId: string | undefined,
  active: RefObject<boolean>,
) {
  const ref = useMemo(() => previewFor(teamId, url), [teamId, url])
  const query = useQuery(
    {
      queryKey: [
        ...queryKeys.team(teamId),
        PAGES_KEY,
        'comments',
        userId,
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
  const [notes, setNotes] = useState<PageMark[] | null>(null)
  const [sending, setSending] = useState(false)
  const scope = useMemo(() => ({ userId, ref, url }), [userId, ref, url])
  const [prior, setPrior] = useState(scope)
  const showing = useRef<typeof scope | null>(null)

  if (prior !== scope) {
    setPrior(scope)
    setNotes(null)
    setSending(false)
  }
  const valid = () => showing.current === scope && active.current && view.current?.getURL() === url

  const transfer = async (rows: PageMark[], current: () => boolean, delivered?: () => void) => {
    if (!ref || !userId || !options || !current()) return false
    const bytes = await readPreviewFile(ref)
    const screenshots = rows.map((row) => row.image)

    return preparePageChat(
      ref,
      ref.title,
      bytes,
      (chatId) => {
        delivered?.()
        openInApp(
          pageLocationForNavigation(
            emptyNavigation({ kind: 'team', teamId }, 'team.agent', { agentSessionId: chatId }),
          ).href,
        )
      },
      userId,
      {
        text: rows
          .map(
            ({ picked, note }, i) =>
              (rows.length === 1 ? '' : `${String(i + 1)}. `) + mark(ref, picked, note),
          )
          .join(''),
        screenshot: screenshots.length === 1 ? screenshots[0]! : screenshots,
        current,
        verify: async () => {
          const fresh = await readChoices(ref)

          if (
            !fresh ||
            options.latest.fileId !== fresh.latest.fileId ||
            options.published !== fresh.published
          ) {
            void query.refetch()

            return false
          }

          return true
        },
      },
    )
  }

  const comments = useBrowserComments(
    view,
    onComment,
    ref
      ? async (picked, note, image, current, delivered) => {
          if (!userId || !valid() || !current()) return false
          const row = { picked, note, image }

          const next = [...(notes ?? []), row]

          if (!pageImagesFit(next.map((entry) => entry.image))) {
            toast.error(t('Too big to keep (over 5 MB).'))

            return false
          }
          if (!notes) return transfer(next, () => valid() && current(), delivered)
          setNotes(next)

          return true
        }
      : undefined,
  )

  const { reset, discardDrawing } = comments
  // A read that only failed to arrive is not a refusal: the send reads again anyway.
  const lost =
    !!ref && (options === null || (query.isError && isConversationUnavailable(query.error)))

  useEffect(() => {
    if (lost) discardDrawing()
  }, [lost, discardDrawing])

  useLayoutEffect(() => {
    showing.current = scope
    reset()

    return () => {
      showing.current = null
    }
  }, [scope, reset])

  const ready = async () => {
    if (!notes?.length || sending || !valid()) return
    setSending(true)
    try {
      if (await transfer(notes, valid)) setNotes(null)
      else if (valid()) toast.error(t('Preview unavailable'))
    } catch (error) {
      if (valid())
        toast.apiError(t('Could not get the page from the Bot’s Drive'), error, {
          fallback: t('Try again.'),
        })
    } finally {
      if (showing.current === scope) setSending(false)
    }
  }

  const change = async (revision: PageVersion) => {
    if (!ref || comments.active || notes) return
    try {
      const link = await previewLink(ref, revision)

      if (view.current?.getURL() === url) await view.current.loadURL(link)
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
        <>
          <RevisionButtons
            revision={ref.version}
            options={options}
            disabled={comments.active || notes !== null}
            change={(next) => void change(next)}
          />
          {userId && (
            <ReviewNotes
              notes={notes}
              change={setNotes}
              disabled={comments.active || sending}
              keep={sending || comments.saving}
              pick={comments.toggle}
              ready={() => void ready()}
            />
          )}
        </>
      ) : (
        t('Loading…')
      )}
    </div>
  )

  return {
    ...comments,
    box: { version: ref?.version, collecting: notes !== null },
    saving: comments.saving || sending,
    toolbar,
    available: ref
      ? !!userId && !!options && !query.isError && (!notes || notes.length < MAX_PAGE_MARKS)
      : !!onComment && !url.includes('/mexerica-storage/objects/'),
  }
}
