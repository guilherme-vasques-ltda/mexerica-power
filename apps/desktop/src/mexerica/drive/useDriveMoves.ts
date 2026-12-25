import { useMutation } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { canMoveTo, itemErrorOf, itemName, moveItem } from './items'
import { useDriveDrop } from './useDriveDrop'
import { unanswered } from './useDriveUpload'

import type { DriveItem } from './items'
import type { Location } from './library'
import type { Row } from './listing'
import type { DriveUpload } from './useDriveUpload'
import type { DragEvent, MouseEvent } from 'react'

type Options = {
  teamId: string
  location: Location
  rows: Row[]
  send?: DriveUpload['send']
  folders: boolean
  refresh: () => void
}

function movable({ rows, location, send, folders }: Options) {
  const result = new Map<string, DriveItem>()
  const { target, folder } = location

  if (!send || !target || location.category !== 'active') return result
  for (const { key, doc, file, shared, name, locked } of rows) {
    if (doc) {
      if (doc.canEdit && !shared) result.set(key, { type: 'document', target, doc })
    } else if (file) {
      if (file.state === 'ready') result.set(key, { type: 'file', target, file })
    } else if (folders && !locked)
      result.set(key, { type: 'folder', target, path: folder ? `${folder}/${name}` : name })
  }

  return result
}

type Batch = { entries: [string, DriveItem][]; folder: string }

export function useDriveMoves(options: Options) {
  const { teamId, location, send, refresh } = options
  const candidates = movable(options)
  const [selection, setSelection] = useState<{ location: Location; keys: string[] }>()
  const [picker, setPicker] = useState<Location>()
  const checked = selection?.location === location ? selection.keys : []
  const setChecked = (keys: string[]) => setSelection({ location, keys })
  const setPicking = (open: boolean) => setPicker(open ? location : undefined)
  const anchor = useRef<string | undefined>(undefined)
  const selected = checked.filter((key) => candidates.has(key))

  function clear() {
    anchor.current = undefined
    setChecked([])
    setPicking(false)
  }

  const moving = useMutation(
    {
      mutationFn: async ({ entries, folder }: Batch) => {
        const failed: { key: string; name: string; error: unknown }[] = []

        for (const [index, [key, item]] of entries.entries()) {
          try {
            await moveItem(teamId, item, folder)
          } catch (error) {
            // A refusal is about this item. With no answer at all, the others would only wait too.
            const left = unanswered(error) ? entries.slice(index) : [[key, item] as const]

            for (const [id, one] of left) failed.push({ key: id, name: itemName(one), error })
            if (left.length > 1) break
          }
        }

        return failed
      },
      onSuccess: (failed, { folder }) => {
        if (failed.length) {
          const names = failed
            .slice(0, 3)
            .map((item) => item.name)
            .join(', ')
          const title =
            failed.length > 3
              ? `${names} ${t('+{count} more', { count: failed.length - 3 })}`
              : names

          toast.apiError(title, failed[0].error, {
            fallback: itemErrorOf(failed[0].error) ?? t('Could not save the change. Try again.'),
          })
        } else toast.success(t('Done'), folder || t('All folders'))
        refresh()
      },
    },
    queryClient,
  )

  useLayoutEffect(() => {
    anchor.current = undefined
  }, [location])

  function accepts(keys: string[], folder: string) {
    return (
      !moving.isPending &&
      Boolean(keys.length) &&
      keys.every((key) => {
        const item = candidates.get(key)

        return item !== undefined && canMoveTo(item, folder)
      })
    )
  }

  function move(keys: string[], folder: string) {
    if (!accepts(keys, folder)) return
    const entries: Batch['entries'] = keys.map((key) => [key, candidates.get(key)!])

    setPicking(false)
    moving.mutate(
      { entries, folder },
      {
        onSuccess: (failed) => {
          anchor.current = undefined
          setChecked(failed.map(({ key }) => key))
        },
      },
    )
  }

  const drop = useDriveDrop({ location, send, accepts, move })

  function toggle(key: string, range = false) {
    if (moving.isPending || !candidates.has(key)) return
    if (range && anchor.current && candidates.has(anchor.current)) {
      const keys = [...candidates.keys()]
      const a = keys.indexOf(anchor.current)
      const b = keys.indexOf(key)

      setChecked(keys.slice(Math.min(a, b), Math.max(a, b) + 1))

      return
    }
    anchor.current = key
    setChecked(selected.includes(key) ? selected.filter((id) => id !== key) : [...selected, key])
  }

  function source(key: string) {
    if (!candidates.has(key) || moving.isPending) return

    return {
      draggable: true,
      onDragStart(event: DragEvent) {
        const keys = selected.includes(key) ? selected : [key]

        drop.start(event, keys)
      },
      onDragEnd: drop.reset,
      onClickCapture(event: MouseEvent) {
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
          event.preventDefault()
          event.stopPropagation()
          toggle(key, event.shiftKey)
        }
      },
    }
  }

  return {
    source,
    destination: drop.destination,
    toggle,
    selected,
    selectable: (key: string) => candidates.has(key),
    pending: moving.isPending,
    clear,
    picking: picker === location,
    setPicking,
    accepts: (path: string) => accepts(selected, path),
    move: (path: string) => move(selected, path),
  }
}

export type DriveMoves = ReturnType<typeof useDriveMoves>
