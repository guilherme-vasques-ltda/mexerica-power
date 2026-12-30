import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { LoadFailed } from '../../views/settings/shared'

import { deletePublicLink, driveChoices, publicLinkInventory } from '../drive/client'
import { scopeOptions, targetKey } from '../drive/library'
import { publicLinksKey } from '../drive/usePublicLinks'

import { ConfirmChange } from './ConfirmChange'
import { LinkActions } from './LinkActions'

import type { DriveTarget, PublicLinkInventoryItem } from '../drive/contract'

export function DriveLinksSection({
  teamId,
  userId,
  initialTarget,
  search,
  focusSearch,
}: {
  teamId: string
  userId: string
  initialTarget?: DriveTarget | null
  search: string[]
  focusSearch: () => void
}) {
  const [target, setTarget] = useState<DriveTarget>(
    initialTarget && initialTarget.scope !== 'bot' ? initialTarget : { scope: 'team' },
  )
  const choices = useQuery(
    { queryKey: queryKeys.driveChoices(teamId, userId), queryFn: () => driveChoices(teamId) },
    queryClient,
  )
  const options = scopeOptions(
    choices.isError || !choices.data ? { users: [], bots: [], groups: [] } : choices.data,
  ).filter((option) => option.target.scope !== 'bot')

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="m-0 text-[15px] font-semibold">{t('Drive in this space')}</h3>
        <AppSelect
          ariaLabel={t('Location')}
          options={options}
          value={targetKey(target)}
          onValueChange={(value) => {
            const next = options.find((option) => option.value === value)

            if (next) setTarget(next.target)
          }}
        />
      </div>
      {choices.isError && (
        <LoadFailed
          message={t('Could not load Drive locations.')}
          onRetry={() => void choices.refetch()}
        />
      )}
      <DriveLinkRows key={targetKey(target)} {...{ target, teamId, userId, search, focusSearch }} />
    </section>
  )
}

type RowsProps = {
  target: DriveTarget
  teamId: string
  userId: string
  search: string[]
  focusSearch: () => void
}

function DriveLinkRows({ target, teamId, userId, search, focusSearch }: RowsProps) {
  const key = publicLinksKey(teamId, userId)
  const queryKey = queryKeys.driveLinkInventory(teamId, userId, targetKey(target))
  const [selected, setSelected] = useState<PublicLinkInventoryItem | null>(null)
  const list = useQuery(
    { queryKey, queryFn: () => publicLinkInventory(teamId, target), gcTime: 0, staleTime: 0 },
    queryClient,
  )
  const turnOff = useMutation(
    {
      mutationFn: (id: string) => deletePublicLink(teamId, target, id),
      onError: (error) =>
        toast.apiError(t('Could not turn off the public link'), error, {
          fallback: t('Try again.'),
        }),
      onSettled: async (_, error, id) => {
        await queryClient.invalidateQueries({ queryKey: key })
        const refreshed = queryClient.getQueryState<PublicLinkInventoryItem[]>(queryKey)

        if (!error) {
          if (refreshed?.status === 'success' && !refreshed.data?.some((item) => item.id === id)) {
            toast.success(t('Public link turned off'))
          } else {
            toast.error(t('Could not confirm the change.'))
          }
        }
        setSelected(null)
        focusSearch()
      },
    },
    queryClient,
  )

  const items = list.data
    ?.filter((item) => {
      const text = foldSearch([item.name, item.folder, ...item.via].join(' '))

      return search.every((word) => text.includes(word))
    })
    .sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name))

  if (list.isError)
    return (
      <LoadFailed
        message={t('Could not load Drive public links.')}
        onRetry={() => void list.refetch()}
      />
    )
  if (!items)
    return (
      <p role="status" className="m-0 text-secondary">
        {t('Loading…')}
      </p>
    )

  return (
    <>
      {items.length === 0 ? (
        <p role="status" className="m-0 text-secondary">
          {list.data?.length ? t('Nothing matches.') : t('No public links in this Drive location.')}
        </p>
      ) : (
        <ul className="m-0 list-none space-y-2 p-0">
          {items.map((item) => (
            <DriveLinkRow
              key={`${item.kind}:${item.item}`}
              item={item}
              onSelect={() => setSelected(item)}
            />
          ))}
        </ul>
      )}
      {selected?.id && (
        <ConfirmChange
          name={selected.name}
          label={t('Turn off link')}
          note={
            selected.kind === 'folder'
              ? t(
                  'This address will stop opening the folder and its current and future contents. Other links will still work.',
                )
              : t(
                  'This address will stop working. A public folder can still give access to this item.',
                )
          }
          pending={turnOff.isPending}
          onClose={() => setSelected(null)}
          onConfirm={() => turnOff.mutate(selected.id!)}
        />
      )}
    </>
  )
}

const kinds = () => ({ document: t('Document'), file: t('File'), folder: t('Folder') })

export const foldSearch = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function DriveLinkRow({ item, onSelect }: { item: PublicLinkInventoryItem; onSelect: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-surface-panel px-3 py-2">
      <div className="min-w-0 flex-1 basis-48">
        <div className="break-words font-medium">
          <bdi>{item.name}</bdi>
        </div>
        <div className="break-words text-[12px] text-secondary">
          {kinds()[item.kind]}
          {' · '}
          <bdi>{item.folder || '/'}</bdi>
        </div>
        {item.direct && <div className="text-[12px] text-secondary">{t('Direct public link')}</div>}
        {item.via.map((name) => (
          <div key={name} className="break-words text-[12px] text-secondary">
            {t('Public through folder {name}', { name: `\u2068${name}\u2069` })}
          </div>
        ))}
      </div>
      {item.url && item.id && (
        <div className="flex flex-wrap items-center gap-2">
          <LinkActions url={item.url} name={item.name} />
          <Button size="sm" variant="secondary" onClick={onSelect}>
            {t('Turn off link')}
          </Button>
        </div>
      )}
    </li>
  )
}
