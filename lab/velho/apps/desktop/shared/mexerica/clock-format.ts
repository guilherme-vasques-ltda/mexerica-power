export const CLOCK_FORMATS = ['system', '12h', '24h'] as const
export type ClockFormat = (typeof CLOCK_FORMATS)[number]
export type HourCycle = 'h12' | 'h23'
export type ClockSettings = { format: ClockFormat; system: HourCycle }
export type ClockWindowApi = {
  get: () => Promise<ClockSettings>
  set: (format: ClockFormat) => Promise<void>
  subscribe: (listener: (format: ClockFormat) => void) => () => void
}

export function isClockFormat(value: unknown): value is ClockFormat {
  return value === 'system' || value === '12h' || value === '24h'
}

export function systemHourCycle(locale?: string): HourCycle {
  try {
    return new Intl.DateTimeFormat(locale, { hour: 'numeric' }).resolvedOptions().hour12
      ? 'h12'
      : 'h23'
  } catch {
    return systemHourCycle()
  }
}

export function formatClock(
  value: Date | number | string,
  locale: string,
  settings: ClockSettings,
  options: Omit<Intl.DateTimeFormatOptions, 'hour12' | 'hourCycle'> = {},
): string {
  const at = new Date(value)

  if (!Number.isFinite(at.getTime())) return ''
  const explicit = settings.format === '12h' ? 'h12' : 'h23'
  const hourCycle = settings.format === 'system' ? settings.system : explicit
  const hour = hourCycle === 'h23' ? '2-digit' : 'numeric'
  const time = options.timeStyle ? {} : ({ hour, minute: '2-digit' } as const)

  return new Intl.DateTimeFormat(locale, { ...time, ...options, hourCycle }).format(at)
}
