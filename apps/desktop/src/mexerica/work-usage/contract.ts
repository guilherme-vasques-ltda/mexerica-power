export type WorkUsageOperation = {
  kind: 'workUsage'
  month: string
  zone: string
  author?: string
}

export function workUsageRequest(base: string, { month, zone, author }: WorkUsageOperation) {
  if (
    typeof month !== 'string' ||
    !/^20\d{2}-(0[1-9]|1[0-2])$/u.test(month) ||
    typeof zone !== 'string' ||
    !zone ||
    zone.length > 64 ||
    (author !== undefined && (typeof author !== 'string' || !/^[\w.:-]{1,128}$/u.test(author)))
  )
    throw new Error('Invalid work usage query')
  const params = new URLSearchParams({ month, zone, ...(author ? { author } : {}) })

  return { method: 'GET' as const, path: `${base}/work-usage?${params.toString()}` }
}
