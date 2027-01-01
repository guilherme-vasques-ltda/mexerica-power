export const councilFieldClass =
  'w-full min-w-0 rounded-md border border-line-control bg-surface-sheet px-2.5 py-1.5 text-[13px] text-primary outline-none focus-visible:ring-1 focus-visible:ring-line-focus'

export function evidenceNumber(value: string, integer = false): number | undefined {
  if (!value.trim()) return undefined
  const parsed = Number(value)

  return Number.isFinite(parsed) && (!integer || Number.isSafeInteger(parsed)) ? parsed : undefined
}
