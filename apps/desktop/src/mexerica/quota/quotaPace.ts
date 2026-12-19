// Pace calculation inspired by paceOf / paceRemainingPercent in pingdotgg/t3code (MIT License).
// Copyright (c) Ping Labs, Inc. — adapted by Guilherme Vasques Ltda for Mexerica.

import { t } from '../../i18n/index.ts'
import { quotaLeftPercent as windowQuotaLeftPercent } from '../../lib/runtimeQuota.ts'

import type { RuntimeQuotaWindow } from '../../types/runtime.ts'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS
const CLOCK_SKEW_TOLERANCE_MS = 60_000

const EARLY_WINDOW_ELAPSED_SHARE = 0.05
const EARLY_WINDOW_AHEAD_USED_PERCENT = 15
const PACE_TOLERANCE_PERCENT = 5

export type QuotaPaceStatus = 'under' | 'on' | 'ahead'

export type QuotaPace = {
  status: QuotaPaceStatus
  /** Marker offset in % matching the remaining-quota bar direction (100% left -> 0% left). */
  positionPercent: number
  timeLeftPercent: number
  quotaLeftPercent: number
}

export type CalculateQuotaPaceInput = {
  usedPercent: number
  resetsAt: string | null | undefined
  windowDurationMs: number | null | undefined
  now: Date
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value))
}

/** Fixed duration in ms when known from the window label, or null for rolling/monetary windows. */
export function quotaWindowDurationMs(window: RuntimeQuotaWindow): number | null {
  if (window.remainingUsd !== undefined || window.limitUsd !== undefined) return null

  for (const part of window.label.split(' · ')) {
    const hourMatch = /^(\d+)-hour$/u.exec(part)

    if (hourMatch) {
      const hours = Number(hourMatch[1])

      if (hours > 0 && Number.isFinite(hours)) return hours * HOUR_MS

      return null
    }
    if (part === 'Daily') return DAY_MS
    if (part === 'Weekly') return WEEK_MS
  }

  return null
}

/** Computes pace relative to elapsed time in a fixed-duration usage window. */
export function calculateQuotaPace({
  usedPercent,
  resetsAt,
  windowDurationMs,
  now,
}: CalculateQuotaPaceInput): QuotaPace | null {
  if (!Number.isFinite(usedPercent)) return null
  if (windowDurationMs == null || !Number.isFinite(windowDurationMs) || windowDurationMs <= 0) {
    return null
  }
  if (!resetsAt) return null

  const nowMs = now.getTime()
  const resetsAtMs = Date.parse(resetsAt)

  if (!Number.isFinite(nowMs) || !Number.isFinite(resetsAtMs)) return null

  const rawRemainingMs = resetsAtMs - nowMs

  if (rawRemainingMs <= 0 || rawRemainingMs > windowDurationMs + CLOCK_SKEW_TOLERANCE_MS) {
    return null
  }

  const remainingMs = Math.min(rawRemainingMs, windowDurationMs)
  const elapsedShare = 1 - remainingMs / windowDurationMs
  const timeLeftPercent = clampPercent(Math.round((remainingMs / windowDurationMs) * 100))
  const used = clampPercent(usedPercent)
  const quotaLeftPercent = windowQuotaLeftPercent({
    id: '',
    label: '',
    usedPercent: used,
    resetsAt: null,
  })

  let status: QuotaPaceStatus

  if (elapsedShare < EARLY_WINDOW_ELAPSED_SHARE) {
    status = used >= EARLY_WINDOW_AHEAD_USED_PERCENT ? 'ahead' : 'on'
  } else {
    const gap = used - elapsedShare * 100

    if (gap > PACE_TOLERANCE_PERCENT) status = 'ahead'
    else if (gap < -PACE_TOLERANCE_PERCENT) status = 'under'
    else status = 'on'
  }

  return {
    status,
    positionPercent: timeLeftPercent,
    timeLeftPercent,
    quotaLeftPercent,
  }
}

export function quotaWindowPace(
  window: RuntimeQuotaWindow,
  now: Date = new Date(),
): QuotaPace | null {
  return calculateQuotaPace({
    usedPercent: window.usedPercent,
    resetsAt: window.resetsAt,
    windowDurationMs: quotaWindowDurationMs(window),
    now,
  })
}

export function quotaPaceLabel(status: QuotaPaceStatus): string {
  switch (status) {
    case 'under':
      return t('Under pace')
    case 'on':
      return t('On pace')
    case 'ahead':
      return t('Ahead of pace')
  }
}

export function quotaPaceSummary(pace: QuotaPace): string {
  return t('{pace} · {percent}% of window left', {
    pace: quotaPaceLabel(pace.status),
    percent: pace.timeLeftPercent,
  })
}
