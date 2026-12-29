// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQuery } from '@tanstack/react-query'

import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryClient } from '../../lib/query/client'

import {
  driveCopyEnabled,
  driveEnabled,
  driveFoldersEnabled,
  driveMoveEnabled,
  driveOwnPlace,
  driveApprovedCopiesEnabled,
  driveReviewsEnabled,
  reviewRequests,
  drivePublicLinksEnabled,
  wikiSuggestionsEnabled,
} from './client'

/** The rail and restored tabs share a single check. Old servers show no Drive controls. */
export function useDriveAvailability(enabled = true) {
  const user = useCurrentUser()

  return useQuery(
    {
      queryKey: ['user', user?.id, 'mexerica-drive-enabled'],
      queryFn: driveEnabled,
      enabled: enabled && Boolean(user?.id),
      staleTime: 300_000,
      refetchInterval: 300_000,
      retry: false,
    },
    queryClient,
  )
}

function useDriveFlag(name: string, queryFn: () => Promise<boolean>) {
  const user = useCurrentUser()
  const check = useQuery(
    {
      queryKey: ['user', user?.id, `mexerica-drive-${name}`],
      queryFn,
      enabled: Boolean(user?.id),
      staleTime: 300_000,
      retry: false,
    },
    queryClient,
  )

  return check.data === true
}

/** Old servers cannot move documents, so the move controls stay hidden. */
export const useDriveMove = () => useDriveFlag('move', driveMoveEnabled)

/** An older server knows no empty folders, so nothing that makes or changes one is shown. */
export const useDriveFolders = () => useDriveFlag('folders', driveFoldersEnabled)

/** An older server cannot copy a file, so only documents are duplicated there. */
export const useDriveCopy = () => useDriveFlag('copy', driveCopyEnabled)

/** An older server, or one whose operator turned them off, has no public links. */
export const useDriveApprovedCopies = () =>
  useDriveFlag('approved-copies', driveApprovedCopiesEnabled)
export const useWikiSuggestionsEnabled = () =>
  useDriveFlag('wiki-suggestions', wikiSuggestionsEnabled)
export const useDriveReviews = () => useDriveFlag('reviews', driveReviewsEnabled)
export const useDrivePublicLinks = () => useDriveFlag('public-links', drivePublicLinksEnabled)

/** Whether to say where documents are kept and to offer a computer; an old server never says. */
export const useDriveOwnPlace = () => useDriveFlag('own-place', driveOwnPlace)

export function useDriveEnabled(enabled = true) {
  const check = useDriveAvailability(enabled)

  return enabled && check.data === true
}

export const reviewKey = (teamId: string, user: string) => ['user', user, 'drive-requests', teamId]

export function useDriveRequests(teamId: string) {
  const enabled = useDriveReviews()
  const user = useCurrentUser()?.id ?? ''
  const query = useQuery(
    {
      queryKey: reviewKey(teamId, user),
      queryFn: () => reviewRequests(teamId),
      enabled: enabled && Boolean(user),
      gcTime: 0,
      refetchInterval: 30000,
      retry: false,
    },
    queryClient,
  )

  return { query, items: enabled && !query.isError ? (query.data ?? []) : [], user }
}
