import { t } from '../../i18n/index.ts'

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${String(Math.max(0, Math.round(ms)))} ms`
  const seconds = ms / 1000

  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`
  const whole = Math.round(seconds)

  return `${String(Math.floor(whole / 60))}m ${String(whole % 60).padStart(2, '0')}s`
}

export function formatActivityTime(iso: string, now: Date = new Date()): string {
  const at = new Date(iso)
  const diffMs = now.getTime() - at.getTime()

  if (Number.isNaN(at.getTime())) return ''
  if (diffMs < 60_000) return t('Just now')
  if (diffMs < 3_600_000) return t('{n}m ago', { n: Math.floor(diffMs / 60_000) })
  if (diffMs < 86_400_000) return t('{n}h ago', { n: Math.floor(diffMs / 3_600_000) })

  return at.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
