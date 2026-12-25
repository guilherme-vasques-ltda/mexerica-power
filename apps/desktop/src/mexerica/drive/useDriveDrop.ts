import { useLayoutEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { canListFiles } from './library'

import type { Location } from './library'
import type { DriveUpload } from './useDriveUpload'
import type { DragEvent } from 'react'

const INTERNAL = 'application/x-mexerica-drive'

type Options = {
  location: Location
  send?: DriveUpload['send']
  accepts: (keys: string[], folder: string) => boolean
  move: (keys: string[], folder: string) => void
}

/** Never trust paths or IDs from a drag outside this Drive. */
export function useDriveDrop({ location, send, accepts, move }: Options) {
  const source = useRef<string[]>([])
  const [over, setOver] = useState<{ location: Location; folder: string }>()

  function reset() {
    source.current = []
    setOver(undefined)
  }

  useLayoutEffect(() => {
    source.current = []
  }, [location])

  function start(event: DragEvent, keys: string[]) {
    source.current = keys
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData(INTERNAL, String(keys.length))
  }

  function destination(folder: string, background = false) {
    function receive(event: DragEvent) {
      const data = event.dataTransfer
      const internal = data.types.includes(INTERNAL)

      if (!internal && !data.types.includes('Files')) return
      event.preventDefault()
      // An invalid destination must not fall through to the open folder.
      event.stopPropagation()
      // React also brings here what is dropped on a dialog opened from this place.
      if (!event.currentTarget.contains(event.target as Node)) {
        data.dropEffect = 'none'

        return
      }
      const keys = source.current
      const allowed = internal
        ? !background && keys.length > 0 && accepts(keys, folder)
        : Boolean(send) && canListFiles({ ...location, folder })

      if (event.type === 'dragover') {
        data.dropEffect = allowed ? (internal ? 'move' : 'copy') : 'none'
        if (!allowed) setOver(undefined)
        else if (over?.location !== location || over.folder !== folder)
          setOver({ location, folder })

        return
      }
      reset()
      if (!allowed) return
      if (internal) {
        move(keys, folder)

        return
      }
      if ([...data.items].some((item) => item.webkitGetAsEntry?.()?.isDirectory))
        toast.error(t('Folders cannot be dropped here. Drop the files inside them.'))
      else send?.([...data.files], folder)
    }

    return {
      'data-drop-target': (over?.location === location && over.folder === folder) || undefined,
      onDragOver: receive,
      onDrop: receive,
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver((old) => (old?.folder === folder ? undefined : old))
      },
    }
  }

  return { start, reset, destination }
}
