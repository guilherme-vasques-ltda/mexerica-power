// The Wiki screen's data, address moves, copies and writing controls, in one hook.
import { useMutation, useQuery } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { runtimeInstancesQuery } from '../../../lib/query/runtime'
import { projectNotesQuery, useProjectNotesEnabled } from '../../projects/queries'

import { openWikiPlace, wikiPageHref } from './address'
import { refreshWiki, saveWikiSettings } from './client'
import { useWikiData, wikiKeys } from './queries'
import { useWikiEditing } from './useWikiEditing'
import { useWikiSuggestions } from './useWikiSuggestions'

import type { WikiBlock } from '../../../../shared/mexerica/project-wiki.ts'
import type { WikiPlace } from './address'

export function useWikiScreen({
  teamId,
  userId,
  projectId,
  place,
}: {
  teamId: string
  userId: string
  projectId: string
  place: WikiPlace
}) {
  const { page: docQuery, versions: versionsQuery } = useWikiData(teamId, userId, projectId)
  const wiki = docQuery.data
  const versions = versionsQuery.data
  const [mapPick, setMapPick] = useState<string>()
  const [storedLastPage, setStoredLastPage] = useState<string>()
  const [changesOnly, setChangesOnly] = useState<string>()
  const keepsNotes = useProjectNotesEnabled(teamId)
  const notes = useQuery(
    {
      ...projectNotesQuery(teamId, userId, projectId, 'active'),
      enabled: keepsNotes && Boolean(teamId && userId && projectId),
    },
    queryClient,
  )
  const waiting = Boolean(wiki?.pending && wiki.waiting === 'computer')
  const runtimes = useQuery({ ...runtimeInstancesQuery(teamId), enabled: waiting }, queryClient)
  const runtime = runtimes.data?.find((item) => item.id === wiki?.auto.runtimeId)
  const waitingComputer = runtime?.local?.deviceLabel
  const lastPageId = place.view === 'page' ? place.pageId : storedLastPage
  const editing = useWikiEditing({
    teamId,
    userId,
    projectId,
    revision: wiki?.revision ?? 0,
  })
  const suggestions = useWikiSuggestions({ teamId, userId, projectId })
  const suggestionActions = wiki?.canEdit
    ? {
        open: suggestions.open,
        savingId: suggestions.savingId,
        onToggle: suggestions.toggle,
        onAccept: suggestions.accept,
        onDismiss: suggestions.dismiss,
      }
    : undefined
  const editFor = wiki?.canEdit ? editing.editFor : undefined
  const startEdit = wiki?.canEdit ? editing.startEdit : undefined

  const refresh = useMutation(
    {
      mutationFn: () => refreshWiki(teamId, projectId),
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: wikiKeys.doc(teamId, userId, projectId) })
      },
      onError: (error: unknown) => toast.apiError(t('Could not start writing the Wiki'), error),
    },
    queryClient,
  )
  const stop = useMutation(
    {
      mutationFn: () => saveWikiSettings(teamId, projectId, { on: false }),
      onSuccess: (answer) => {
        queryClient.setQueryData(wikiKeys.doc(teamId, userId, projectId), answer)
      },
      onError: (error: unknown) => toast.apiError(t('Could not stop writing the Wiki'), error),
    },
    queryClient,
  )
  const go = useCallback(
    (next: string) => {
      openWikiPlace(teamId, projectId, next)
    },
    [teamId, projectId],
  )
  const openPage = useCallback(
    (pageId: string) => {
      setStoredLastPage(pageId)
      go(pageId)
    },
    [go],
  )
  const openHome = useCallback(() => go('home'), [go])
  const openNotes = useCallback(() => go('notes'), [go])
  const openMap = useCallback(
    (pageId?: string) => {
      if (place.view === 'map' && !pageId) {
        if (lastPageId) go(lastPageId)
        else go('home')

        return
      }
      if (pageId) setMapPick(pageId)
      go('map')
    },
    [place.view, lastPageId, go],
  )
  const openChanges = useCallback(
    (pageId?: string) => {
      setChangesOnly(pageId)
      go('changes')
    },
    [go],
  )
  const origin =
    window.location?.origin && window.location.origin !== 'null' ? window.location.origin : ''
  const copy = (url: string) => {
    void navigator.clipboard?.writeText(url).catch(() => {})
    toast.success(t('Address copied.'))
  }
  const copyPage = useCallback(
    (pageId: string) => copy(`${origin}${wikiPageHref(teamId, projectId, pageId)}`),
    [origin, teamId, projectId],
  )
  const copyPart = useCallback(
    (block: WikiBlock) =>
      copy(`${origin}${wikiPageHref(teamId, projectId, block.page)}#${block.id}`),
    [origin, teamId, projectId],
  )

  return {
    docQuery,
    versionsQuery,
    wiki,
    versions,
    noteCount: notes.data?.length ?? 0,
    waitingComputer,
    refresh,
    stop,
    mapPick,
    setMapPick,
    lastPageId,
    changesOnly,
    setChangesOnly,
    go,
    openPage,
    openHome,
    openNotes,
    openMap,
    openChanges,
    copyPage,
    copyPart,
    suggestionActions,
    editFor,
    startEdit,
  }
}
