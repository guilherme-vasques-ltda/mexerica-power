import { useMutation } from '@tanstack/react-query'
import { Globe, Link2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { useWorkspaceRowLink } from '../../lib/workspaceRowLink'

import { createPublicLink, deletePublicLink } from './client'
import { itemErrorOf, itemFolder } from './items'
import { ReviewLink } from './ReviewLink'
import { linkedItem, publicLinksKey, usePublicLinks } from './usePublicLinks'

import type { DriveItem } from './items'

type Props = { teamId: string; userId: string; item: DriveItem }

/** The links that open this item to anyone: its own, and those of the folders it is in. */
export function PublicLinks({ teamId, userId, item }: Props) {
  const { target } = item
  const { copyLink } = useWorkspaceRowLink()
  const links = usePublicLinks(teamId, userId, target)
  const wanted = linkedItem(item)
  const parent = `${itemFolder(item)}/`
  const change = useMutation(
    {
      mutationFn: (id: string | undefined) =>
        id === undefined
          ? createPublicLink(teamId, target, wanted)
          : deletePublicLink(teamId, target, id),
      onError: (error, id) =>
        toast.apiError(
          id === undefined
            ? t('Could not create the public link')
            : t('Could not turn off the public link'),
          error,
          { fallback: itemErrorOf(error) },
        ),
      onSettled: () => queryClient.invalidateQueries({ queryKey: publicLinksKey(teamId, userId) }),
    },
    queryClient,
  )

  if (!links.data && !links.isError) return null
  const all = links.data ?? []
  const own = all.find((link) => link.kind === wanted.kind && link.item === wanted.item)
  const shown = [
    ...(own ? [own] : []),
    ...all.filter((link) => link.kind === 'folder' && parent.startsWith(`${link.item}/`)),
  ]

  return (
    <section className="space-y-3 border-t border-line-control pt-3">
      <h3 className="flex items-center gap-2 font-semibold">
        <Globe aria-hidden className="size-4 text-tertiary" />
        {t('Public link')}
      </h3>
      {links.isError ? (
        <p role="alert" className="text-secondary">
          {t('Some items could not be loaded.')}{' '}
          <Button size="xs" variant="ghost" onClick={() => void links.refetch()}>
            {t('Retry')}
          </Button>
        </p>
      ) : (
        <p className="text-secondary">
          {t('Anyone with the link can open it, without signing in to Mexerica.')}{' '}
          {item.type === 'folder' &&
            t('It shows everything in this folder, including what is added later.')}
        </p>
      )}
      {shown.map((link) => (
        <div key={`${link.kind}:${link.item}`} className="space-y-2">
          {link !== own && (
            <p>
              {t('This item also opens with the public link of the folder {name}.', {
                name: link.item,
              })}
            </p>
          )}
          {link.url && link.id && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => void copyLink(link.url!)}>
                <Link2 className="size-4" />
                {t('Copy public link')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={change.isPending}
                onClick={() => change.mutate(link.id)}
              >
                {t('Turn off link')}
              </Button>
            </div>
          )}
        </div>
      ))}
      {links.data && !own && (
        <Button size="sm" disabled={change.isPending} onClick={() => change.mutate(undefined)}>
          <Globe className="size-4" />
          {t('Create public link')}
        </Button>
      )}
      {item.type === 'document' &&
        item.doc.canManage &&
        target.scope !== 'bot' &&
        !item.doc.archived && (
          <ReviewLink
            key={JSON.stringify([teamId, userId, item.doc.id])}
            teamId={teamId}
            userId={userId}
            doc={item.doc}
          />
        )}
    </section>
  )
}
