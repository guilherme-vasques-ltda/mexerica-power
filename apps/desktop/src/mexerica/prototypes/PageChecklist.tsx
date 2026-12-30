import { useQuery } from '@tanstack/react-query'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'

import { accountLeft, accountScoped, showsUser } from '../../app/accountStorage'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { NOW, queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { PAGES_KEY } from '../pages/refreshPages'

import { pageChecklist } from './checklist-preference'
import {
  checklistItems,
  checklistKeys,
  readChecklist,
  refreshChecklist,
  saveChecklistItem,
  subscribeToChecklist,
} from './checklist'
import { readPreviewFile } from './reference'

import type { ChecklistItem } from './checklist'
import type { Reference } from './reference'

type Preview = { reference: Reference; userId: string; current: () => boolean }

export function PageChecklist(props: Preview) {
  const enabled = pageChecklist.use()

  return enabled && showsUser(props.userId) ? <ChecklistPreview {...props} /> : null
}

function ChecklistPreview({ reference, userId, current }: Preview) {
  const { teamId, botId, artifactId, fileId, sha256 } = reference
  const items = useQuery(
    {
      queryKey: [
        ...queryKeys.team(teamId),
        PAGES_KEY,
        'checklist',
        accountScoped(userId),
        botId,
        artifactId,
        fileId,
        sha256,
      ],
      queryFn: async () => checklistItems(await readPreviewFile(reference)),
      ...NOW,
      gcTime: 0,
    },
    queryClient,
  )

  if (items.isError)
    return (
      <div className="bg-surface-panel px-3 py-1">
        <Button variant="secondary" size="xs" onClick={() => void items.refetch()}>
          {t('Checklist')} · {t('Try again')}
        </Button>
      </div>
    )

  if (!items.data?.length) return null

  return (
    <Checklist
      items={items.data}
      keys={checklistKeys(userId, reference, items.data)}
      refreshing={items.isFetching}
      current={() => !items.isFetching && !accountLeft() && showsUser(userId) && current()}
    />
  )
}

function Checklist({
  items,
  keys,
  current,
  refreshing,
}: {
  items: ChecklistItem[]
  keys: string[]
  refreshing: boolean
  current: () => boolean
}) {
  const [opened, setOpened] = useState(false)
  const groupId = useId()
  const state = useSyncExternalStore(subscribeToChecklist, () => readChecklist(keys))

  useEffect(() => {
    if (opened && state === null)
      toast.error(t('Could not load checklist progress.'), t('Try again.'))
  }, [opened, state])

  function change(key: string, checked: boolean) {
    if (!current()) return
    try {
      saveChecklistItem(key, checked)
    } catch {
      toast.error(t('Could not save checklist progress.'), t('Try again.'))
    }
  }

  return (
    <div className="bg-surface-panel px-3 py-1 text-xs text-secondary">
      <Button
        variant="secondary"
        size="xs"
        aria-expanded={opened}
        aria-controls={groupId}
        onClick={() => setOpened(!opened)}
      >
        {t('Checklist')}
        {state !== null && (
          <span role="status" className="tabular-nums">
            {t('{count} of {total}', {
              count: String(state.replaceAll('0', '').length),
              total: String(items.length),
            })}
          </span>
        )}
      </Button>
      <section id={groupId} hidden={!opened} aria-label={t('Checklist')} aria-busy={refreshing}>
        {state === null ? (
          <Button variant="ghost" size="xs" onClick={refreshChecklist}>
            {t('Try again')}
          </Button>
        ) : (
          <>
            <ul className="max-h-36 overflow-auto py-1">
              {items.map(({ label, identity }, index) => (
                <li key={identity}>
                  <label className="flex items-center gap-2 py-1">
                    <Checkbox
                      aria-label={label}
                      checked={state[index] === '1'}
                      disabled={refreshing}
                      onCheckedChange={(checked) => change(keys[index]!, checked)}
                    />
                    <span className="min-w-0 break-words" dir="auto">
                      {label}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="py-1 text-tertiary">{t('Saved on this computer')}</p>
          </>
        )}
      </section>
    </div>
  )
}
