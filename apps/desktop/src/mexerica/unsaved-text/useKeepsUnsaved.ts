import { useLayoutEffect } from 'react'

import { dropUnsavedText, keepUnsavedText } from './kept.ts'

/** Keeps `value` under `key` as it changes, for after the app closes; null lets go of it. */
export function useKeepsUnsaved(key: string, value: object | null) {
  const text = value && JSON.stringify(value)

  useLayoutEffect(() => {
    if (text) keepUnsavedText(key, JSON.parse(text))
    else dropUnsavedText(key)
  }, [key, text])
}
