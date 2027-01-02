import { useMemo, useState, useSyncExternalStore } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { parsePresets } from './presetChoices'

import type { ModelPreset } from './presetChoices'

const subscribe = (notify: () => void) => {
  window.addEventListener('storage', notify)

  return () => window.removeEventListener('storage', notify)
}

function read(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return undefined
  }
}

export function useSavedPresets(storageKey: string, reset: () => void) {
  const raw = useSyncExternalStore(subscribe, () => read(storageKey))
  const [revision, refresh] = useState(0)
  const list = useMemo(() => {
    try {
      if (raw !== undefined) return parsePresets(raw)
    } catch {
      // Do not overwrite an unreadable list.
    }
  }, [raw])

  function save(next: ModelPreset[]) {
    try {
      if (raw !== read(storageKey)) {
        refresh(revision + 1)
        toast.error(t('Could not save'), t('Try again.'))

        return false
      }
      const text = JSON.stringify(next)

      parsePresets(text)
      localStorage.setItem(storageKey, text)
      refresh(revision + 1)
      reset()

      return true
    } catch (error) {
      toast.apiError(t('Could not save'), error, { fallback: t('Try again.') })

      return false
    }
  }

  return { list, save, retry: () => refresh(revision + 1) }
}
