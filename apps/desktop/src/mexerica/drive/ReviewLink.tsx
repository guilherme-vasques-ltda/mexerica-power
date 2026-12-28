import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useWorkspaceRowLink } from '../../lib/workspaceRowLink'

import { driveReview, readDocument, reviewAction } from './client'
import { ReviewRecord } from './ReviewRecord'
import { useDriveReviews } from './useDriveEnabled'

import type { DriveEntry } from './contract'

export function ReviewLink({
  teamId,
  userId,
  doc,
}: {
  teamId: string
  userId: string
  doc: DriveEntry
}) {
  const enabled = useDriveReviews()
  const { copyLink } = useWorkspaceRowLink()
  const [preview, show] = useState(false)
  const key = ['user', userId, 'drive-review', teamId, doc.id]
  const link = useQuery(
    {
      queryKey: key,
      queryFn: () => driveReview(teamId, doc.id),
      enabled,
      gcTime: 0,
      refetchInterval: 30000,
      retry: false,
    },
    queryClient,
  )
  const current = link.data
  const version = current?.version ?? doc.version
  const read = useQuery(
    {
      queryKey: [...key, version],
      queryFn: () => readDocument(teamId, doc.id, version),
      enabled: enabled && preview,
      gcTime: 0,
      retry: false,
    },
    queryClient,
  )
  const change = useMutation(
    {
      mutationFn: () =>
        reviewAction(
          teamId,
          doc.id,
          current ? { action: 'revoke', id: current.id } : { action: 'invite', version },
        ),
      onError: (error) =>
        toast.apiError(
          current ? t('Could not turn off the public link') : t('Could not create the public link'),
          error,
        ),
      onSettled: () => link.refetch(),
    },
    queryClient,
  )

  if (!enabled) return null

  return (
    <section className="space-y-2 border-t border-line-control pt-3">
      <h3 className="font-semibold">{t('Review link · one reply in 7 days')}</h3>
      <p>{t('Anyone with the link can open it, without signing in to Mexerica.')}</p>
      {link.isError ? (
        <Button size="sm" variant="ghost" onClick={() => void link.refetch()}>
          {t('Retry')}
        </Button>
      ) : link.isLoading ? (
        <p>{t('Loading…')}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => show(!preview)}
              aria-expanded={preview}
            >
              {t('Preview')} · v{version}
            </Button>
            {current && (
              <span>
                {t('Expires: {date}', { date: new Date(current.expiresAt).toLocaleString(locale) })}
              </span>
            )}
          </div>
          {current && <ReviewRecord record={current} />}
          {preview &&
            (read.isError ? (
              <p role="alert">{t('Preview unavailable')}</p>
            ) : read.data?.version === version ? (
              <div className="max-h-48 overflow-auto rounded-lg bg-surface-sunken p-3 wrap-anywhere">
                <strong>
                  {read.data.title} · v{version}
                </strong>
                <p dir="auto" className="whitespace-pre-wrap">
                  {read.data.content}
                </p>
                <span>{t('Ask for changes')}</span>
              </div>
            ) : (
              <p>{t('Loading…')}</p>
            ))}
          <div className="flex flex-wrap gap-2">
            {current && (
              <Button size="sm" variant="secondary" onClick={() => void copyLink(current.url)}>
                {t('Copy link to version {version}', { version })}
              </Button>
            )}
            {(current || (preview && !read.isError && read.data?.version === version)) && (
              <Button
                size="sm"
                variant={current ? 'ghost' : 'primary'}
                disabled={change.isPending || link.isFetching}
                onClick={() => change.mutate()}
              >
                {current ? t('Turn off link') : `${t('Create public link')} · v${String(version)}`}
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  )
}
