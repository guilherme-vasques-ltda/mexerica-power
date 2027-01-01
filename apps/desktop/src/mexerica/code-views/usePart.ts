import { useState } from 'react'

const PART = 100

/** Columns drawn at first; each cell of each row on screen costs time. */
export const COLUMNS = 50

/** How many of `total` are on screen, and what shows more of them. */
export function usePart(
  total: number,
  part = PART,
): { shown: number; more: (() => void) | undefined } {
  const [shown, setShown] = useState(part)

  return { shown, more: shown < total ? () => setShown((now) => now + part * 2) : undefined }
}
