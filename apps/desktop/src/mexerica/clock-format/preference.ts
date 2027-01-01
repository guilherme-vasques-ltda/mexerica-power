import { useSyncExternalStore } from 'react'

import { formatClock, systemHourCycle } from '../../../shared/mexerica/clock-format.ts'

import type {
  ClockFormat,
  ClockSettings,
  ClockWindowApi,
} from '../../../shared/mexerica/clock-format.ts'

export { CLOCK_FORMATS, isClockFormat } from '../../../shared/mexerica/clock-format.ts'
export type { ClockFormat } from '../../../shared/mexerica/clock-format.ts'

type Presentation = ClockSettings & { timeZone: string }
const clockApi = () => (window as { api?: { clock?: ClockWindowApi } }).api?.clock
const timeZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone
const initial: Presentation = { format: 'system', system: systemHourCycle(), timeZone: timeZone() }
let current = initial
let displayLocale = 'en'
const listeners = new Set<() => void>()

function update(settings: ClockSettings) {
  const next = { ...settings, timeZone: timeZone() }

  if (
    next.format === current.format &&
    next.system === current.system &&
    next.timeZone === current.timeZone
  )
    return
  current = next
  for (const listener of listeners) listener()
}

export function startClockPreference(locale: string) {
  displayLocale = locale
  const api = clockApi()
  let active = true
  let changed = 0
  let requested = 0
  const refresh = async () => {
    const request = ++requested
    const revision = changed
    const settings = await api?.get().catch(() => current)

    if (!active || request !== requested) return
    update(
      settings
        ? { ...settings, format: revision === changed ? settings.format : current.format }
        : current,
    )
  }
  const stop = api?.subscribe((format) => {
    changed += 1
    update({ ...current, format })
  })
  const onRefresh = () => void refresh()

  onRefresh()
  window.addEventListener('focus', onRefresh)
  window.addEventListener('languagechange', onRefresh)

  return () => {
    active = false
    stop?.()
    window.removeEventListener('focus', onRefresh)
    window.removeEventListener('languagechange', onRefresh)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

export function useClockPresentation(): Presentation {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => initial,
  )
}

export async function setClockFormat(format: ClockFormat): Promise<void> {
  const api = clockApi()

  if (!api) throw new Error('Clock settings are unavailable')
  await api.set(format)
}

export function clockLabel(
  at: Date | number | string,
  options?: Parameters<typeof formatClock>[3],
  format: ClockFormat = current.format,
  locale = displayLocale,
): string {
  return formatClock(at, locale, { ...current, format }, options)
}

export function clockExample(format: ClockFormat): string {
  return clockLabel(new Date(2000, 0, 1, 14, 30), undefined, format)
}
