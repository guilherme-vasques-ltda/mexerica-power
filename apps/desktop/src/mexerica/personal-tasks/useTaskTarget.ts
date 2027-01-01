import { useEffect, useRef } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import type { Item } from './contract'

/** Selects the exact task after the private list is loaded, even when it is outside the filter. */
export function useTaskTarget(
  id: string | undefined,
  items: Item[],
  stale: boolean,
  openItem: (item: Item) => void,
) {
  const opened = useRef<string>(undefined)

  useEffect(() => {
    if (!id) opened.current = undefined
    if (!id || stale || opened.current === id) return
    opened.current = id
    const item = items.find((item) => item.id === id)

    if (item) openItem(item)
    else
      toast.error(
        t('This task could not be opened'),
        t('It may have been deleted, or the connection failed.'),
      )
  }, [id, items, openItem, stale])
}
