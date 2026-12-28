import { useEffect, useRef, useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { fixedTemplate, launchArchive } from './launch'
import { bind } from './media/project'
import { parseProduction } from './production'

import type { Production } from './production'
import type { WorkingCut } from './revision'

export type Draft = { project: WorkingCut; base?: Production; seen?: string }
type RecordData = Omit<Draft, 'project'> & Pick<WorkingCut, 'plan' | 'levels'>

function readCut(row: RecordData, files: Map<string, Blob>): Draft {
  const plan = parseProduction(fixedTemplate(row.plan.estilo) ? launchArchive(row.plan) : row.plan)
  let checked = new Map<string, Blob>()

  for (const [id, blob] of files) checked = bind(plan, checked, id, blob)

  return { project: { plan, files: checked, levels: row.levels }, base: row.base, seen: row.seen }
}

// One local cut per account, team, Bot and conversation. Write the small plan
// and the media separately in one transaction so typing never recopies a video.
export function useCutDraft(scope: string, restore: (draft: Draft) => void) {
  const [status, set] = useState<
    'loading' | 'ready' | 'failed' | 'saving' | 'saved' | 'offline' | 'lost'
  >('loading')
  const [attempt, retry] = useState(0)
  const db = useRef<IDBDatabase | undefined>(undefined)
  const savedFiles = useRef<ReadonlyMap<string, Blob> | undefined>(undefined)
  const serial = useRef(0)

  useEffect(() => {
    let active = true

    function failed(error: unknown) {
      if (!active) return
      set('failed')
      toast.apiError(t("Drafts didn't load."), error, { fallback: t('Try again') })
    }

    try {
      const open = indexedDB.open('mexerica-motion-drafts', 1)

      open.onupgradeneeded = () => {
        open.result.createObjectStore('drafts')
        open.result.createObjectStore('media')
      }
      open.onerror = () => failed(open.error)
      open.onsuccess = () => {
        const connection = open.result

        if (!active) {
          connection.close()

          return
        }
        db.current = connection
        const tx = connection.transaction(['drafts', 'media'])
        const row = tx.objectStore('drafts').get(scope)
        const media = tx.objectStore('media').get(scope)

        tx.onabort = () => failed(tx.error)
        tx.oncomplete = () => {
          if (!active) return
          try {
            if (row.result) {
              const draft = readCut(row.result as RecordData, media.result as Map<string, Blob>)

              savedFiles.current = draft.project.files
              restore(draft)
            }
            set(row.result ? 'saved' : 'ready')
          } catch (err) {
            failed(err)
          }
        }
      }
    } catch (err) {
      failed(err)
    }

    return () => {
      active = false
      serial.current++
      db.current?.close()
      db.current = undefined
    }
  }, [scope, restore, attempt])

  function store(draft?: Draft, removed?: () => void) {
    if (status === 'offline') return removed?.()
    const id = ++serial.current
    const database = db.current

    function fail(error: unknown) {
      if (id !== serial.current) return
      set('lost')
      savedFiles.current = undefined
      toast.apiError(
        draft ? t("Couldn't save the draft") : t("Couldn't discard the draft"),
        error,
        {
          fallback: t('It could not be saved on this device.'),
        },
      )
    }
    if (!database) return fail(new Error('No draft storage'))
    let tx: IDBTransaction | undefined

    try {
      tx = database.transaction(['drafts', 'media'], 'readwrite')
      tx.onabort = () => fail(tx?.error)
      tx.oncomplete = () => {
        if (id !== serial.current) return
        savedFiles.current = draft?.project.files
        set(draft ? 'saved' : 'ready')
        removed?.()
      }
      if (draft) {
        const {
          project: { plan, files, levels },
          base,
          seen,
        } = draft

        tx.objectStore('drafts').put({ plan, levels, base, seen }, scope)
        if (savedFiles.current !== files) {
          savedFiles.current = undefined
          tx.objectStore('media').put(files, scope)
        }
      } else {
        savedFiles.current = undefined
        tx.objectStore('drafts').delete(scope)
        tx.objectStore('media').delete(scope)
      }
      set('saving')
    } catch (error) {
      if (tx) {
        tx.onabort = null
        tx.abort()
      }
      fail(error)
    }
  }

  return {
    status,
    store,
    offline: () => set('offline'),
    again: () => {
      set('loading')
      retry((n) => n + 1)
    },
  }
}
