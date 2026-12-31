import { useState } from 'react'

const PART = 100

/** How many of `total` are on screen, and what shows more of them. */
export function usePart(total: number): { shown: number; more: (() => void) | undefined } {
  const [shown, setShown] = useState(PART)

  return { shown, more: shown < total ? () => setShown((now) => now + PART * 2) : undefined }
}
