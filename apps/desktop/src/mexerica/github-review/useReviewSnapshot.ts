// Copyright Guilherme Vasques Ltda. See NOTICE.
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { queryKeys } from '../../lib/query/keys'

import { reviewFreshness, reviewSnapshot } from './snapshot'

import type { ReviewSnapshot } from './snapshot'
import type { UseQueryResult } from '@tanstack/react-query'
import type { GithubPRDetail } from '../../types'

export function useReviewSnapshot(
  pullKey: ReturnType<typeof queryKeys.githubPull>,
  pullQuery: UseQueryResult<GithubPRDetail | null>,
) {
  const client = useQueryClient()
  const queryKey = queryKeys.githubPullReview(pullKey)
  const { data: snapshot } = useQuery<ReviewSnapshot>({
    queryKey,
    queryFn: skipToken,
    gcTime: Infinity,
  })
  const [capture, setCapture] = useState<'idle' | 'checking' | 'failed'>('idle')
  const liveConfirmed = pullQuery.isSuccess && pullQuery.isFetchedAfterMount && !pullQuery.isPaused
  const freshness =
    snapshot && (!pullQuery.isFetching || pullQuery.isFetchedAfterMount)
      ? reviewFreshness(snapshot, liveConfirmed ? (pullQuery.data ?? undefined) : undefined)
      : undefined

  async function refresh() {
    setCapture('checking')
    const result = await pullQuery.refetch({ cancelRefetch: false })
    const next =
      result.isSuccess && result.data && reviewSnapshot(result.data, result.dataUpdatedAt)

    if (!next) {
      setCapture('failed')

      return
    }

    client.setQueryData(queryKey, next)
    setCapture('idle')
  }

  return { snapshot, freshness, capture, refresh }
}
