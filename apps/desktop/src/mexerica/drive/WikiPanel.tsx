import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { VersionDiff } from '../text-compare/VersionDiff'
import { ReferencePicker, ReferenceSummary } from '../wiki/References'
import { reverseLinks } from '../wiki/links'
import { listDocuments, readDocument } from './client'
import { DRIVE_RECHECK_MS } from './browser'
import type { DriveEntry, WikiLink } from './contract'
import type { Session } from './EditorSession'

function item(page: DriveEntry) {
  return {
    id: page.id,
    title: page.title,
    updatedAt: page.updatedAt,
    revision: page.edition ?? '',
    reviewable: true,
    references: page.references ?? [],
    caption: t('Version {version}', { version: page.version }),
  }
}

export function WikiPanel({
  session,
  teamId,
  wiki,
  close,
}: {
  session: Session
  teamId: string
  wiki: boolean
  close: () => void
}) {
  const { head, draft, ready, update, pending } = session
  const userId = useCurrentUser()?.id
  const key = [...queryKeys.team(teamId), 'drive', userId, 'list', true, 'references']
  const [selection, select] = useState<string>()
  const [references, set] = useState<WikiLink[]>(head.references ?? [])
  const changed = JSON.stringify(references) !== JSON.stringify(head.references)
  const options = { gcTime: 0, staleTime: 0, retry: false, refetchInterval: DRIVE_RECHECK_MS }
  const list = useQuery(
    {
      ...options,
      queryKey: key,
      queryFn: () => {
        // DriveView already rechecks team originals, including after this panel closes.
        if (!wiki && head.scope !== 'team')
          void queryClient.refetchQueries({
            queryKey: [...queryKeys.team(teamId), 'drive', userId, 'document', false, head.id],
            exact: true,
            type: 'active',
          })

        return listDocuments(teamId, true)
      },
    },
    queryClient,
  )
  const items = list.isError
    ? []
    : (list.data ?? []).filter((doc) => doc.edition && !doc.archived).map(item)
  const published = items.find((row) => row.id === head.id)
  const current = published?.revision === head.edition
  const target = items.find((row) => row.id === (selection ?? (!wiki ? head.id : undefined)))
  const preview = useQuery(
    {
      ...options,
      queryKey: [...key, target?.id, target?.revision],
      enabled: !!target,
      refetchInterval: false,
      queryFn: () => readDocument(teamId, target!.id, 'wiki'),
    },
    queryClient,
  )
  const doc =
    !preview.isError && preview.data?.edition === target?.revision ? preview.data : undefined
  const edit = !wiki && head.canPublish && current && ready && !pending && !!head.sequence
  const visible = references.filter((link) => items.some((row) => row.id === link.id))
  const save = async (links: WikiLink[], confirm: boolean) => {
    if (!edit || !head.sequence || (confirm && !doc)) return
    const ok = await update(
      confirm
        ? { action: 'review', expectedSequence: head.sequence, references: links }
        : { action: 'edit', ...draft, references: links },
    )

    if (ok) close()
  }

  const retry = async () => {
    if (list.isError) await list.refetch()
    else if (wiki) {
      await queryClient.invalidateQueries({
        queryKey: [...queryKeys.team(teamId), 'drive', userId, 'document', true, head.id],
      })
    } else await session.reload()
  }

  return (
    <Modal open title={t('Citations')} onClose={pending ? undefined : close} width={720}>
      <div className="max-h-[70vh] space-y-3 overflow-auto p-4 text-sm">
        {list.isPending ? (
          <p>{t('Loading…')}</p>
        ) : list.isError || !current ? (
          <div role="alert">
            {list.isError
              ? t('Some items could not be loaded.')
              : t('The document has changed. Check the latest version.')}
            <Button size="xs" disabled={!!pending} onClick={() => void retry()}>
              {t('Try again')}
            </Button>
          </div>
        ) : (
          <>
            <h3 className="break-words font-medium">{head.title}</h3>
            <ReferenceSummary
              source={item(head)}
              items={items}
              back={reverseLinks(items).get(head.id) ?? []}
              open={select}
              reviewed={doc?.id}
              confirm={edit && !changed ? (links) => void save(links, true) : undefined}
            />
            {edit && (
              <>
                <ReferencePicker
                  items={items.filter((row) => row.id !== head.id)}
                  selected={visible}
                  onChange={set}
                  max={24}
                  disabled={!!pending}
                />
                <Button
                  size="sm"
                  disabled={!changed || visible.length !== references.length}
                  onClick={() => void save(visible, false)}
                >
                  {t('Save')}
                </Button>
              </>
            )}
            {selection && (
              <Button variant="secondary" size="xs" onClick={() => select(undefined)}>
                {t('Back')}
              </Button>
            )}
            {target &&
              (doc ? (
                <section>
                  <h4 className="break-words font-medium">
                    {t('Published')} · {doc.title} · v{doc.version}
                  </h4>
                  {target.id === head.id && !wiki ? (
                    <VersionDiff before={doc} after={draft} />
                  ) : (
                    <p className="whitespace-pre-wrap break-words">{doc.content}</p>
                  )}
                </section>
              ) : (
                <p role="status">
                  {preview.isPending ? t('Loading…') : t('Some items could not be loaded.')}
                </p>
              ))}
          </>
        )}
      </div>
    </Modal>
  )
}
