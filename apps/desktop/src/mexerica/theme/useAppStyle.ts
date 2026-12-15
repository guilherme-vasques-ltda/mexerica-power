// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useState } from 'react'

import { applyStyle, readStyle, saveStyle } from './style'

import type { AppStyle } from './style'

/** The chosen style applies at once; the result says whether it was kept for the next start. */
export function useAppStyle() {
  const [style, setStyleState] = useState<AppStyle>(readStyle)

  const setStyle = useCallback((next: AppStyle): boolean => {
    applyStyle(next)
    setStyleState(next)

    return saveStyle(next)
  }, [])

  return { style, setStyle }
}
