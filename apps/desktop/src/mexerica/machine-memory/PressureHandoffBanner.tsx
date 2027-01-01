// MEP-1209: discreet banner above the composer when an open conversation's host is under live
// memory, disk, or CPU pressure, offering an explicit move to a healthy runtime when one exists.
import { MemoryStick, TriangleAlert, X } from 'lucide-react'
import { useId, useRef, useState, useSyncExternalStore } from 'react'

import {
  dismissDisk,
  diskSnoozed,
  diskSnoozeRevision,
  subscribeDiskSnooze,
} from '../../components/agent/panel/diskSnooze'
import { useClearCachesFix } from '../../components/agent/panel/useClearCachesFix'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { diskWarning } from '../../views/settings/boxMetricsPresentation'
import { useSeeSpace } from '../specialists/use-see-space'

import {
  buildPressureHandoffPlan,
  PRESSURE_DISMISS_TTL_MS,
  pressureDismissKey,
  pressureReasonsText,
} from './pressureHandoff'

import type { AgentDevice } from '../../api/device-types'
import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { HandoffTarget, PressureHandoffPlan } from './pressureHandoff'
import type { ReactNode } from 'react'

export type UsePressureHandoffInput = {
  active: boolean
  sessionId: string | undefined
  device: AgentDevice | undefined
  devices: AgentDevice[]
  runtimeControl: RuntimeControl | undefined
  hasUnsyncedLocalFiles?: boolean
  now?: () => number
}

const dismissedUntil = new Map<string, number>()

// eslint-disable-next-line react-refresh/only-export-components -- test helper for deterministic TTL checks
export function clearPressureDismissals(): void {
  dismissedUntil.clear()
}

function isDismissed(key: string, nowMs: number): boolean {
  const until = dismissedUntil.get(key)

  if (until === undefined) return false
  if (until <= nowMs) {
    dismissedUntil.delete(key)

    return false
  }

  return true
}

// eslint-disable-next-line react-refresh/only-export-components -- hook and its banner live together
export function usePressureHandoff({
  active,
  sessionId,
  device,
  devices,
  runtimeControl,
  hasUnsyncedLocalFiles = false,
  now = Date.now,
}: UsePressureHandoffInput): { banner: ReactNode | null; diskCovered: boolean } {
  useSyncExternalStore(subscribeDiskSnooze, diskSnoozeRevision, diskSnoozeRevision)
  const disk = diskWarning(device)
  const space = useSeeSpace(runtimeControl?.teamId ?? '', device)
  const caches = useClearCachesFix(runtimeControl?.teamId ?? '', device)
  const dialogs = (
    <>
      {space.dialog}
      {caches.dialog}
    </>
  )
  const plan = buildPressureHandoffPlan({
    active,
    device,
    devices,
    runtimeControl,
    hasUnsyncedLocalFiles,
    diskSnoozed: device && disk ? diskSnoozed(device.deviceId, disk.percent) : false,
  })
  const dismissKey = plan ? pressureDismissKey(sessionId, plan.pressure.deviceId) : null
  const [prevDismissKey, setPrevDismissKey] = useState<string | null>(dismissKey)
  const [, setDismissRevision] = useState(0)
  const [confirmingTargetId, setConfirmingTargetId] = useState<string | null>(null)
  const [moving, setMoving] = useState(false)
  const inFlightRef = useRef(false)

  // Clear pending confirmation when pressure resolves or the session/host changes;
  // dismissal itself persists across brief pressure spikes via TTL.
  if (prevDismissKey !== dismissKey) {
    setPrevDismissKey(dismissKey)
    setConfirmingTargetId(null)
  }

  if (!plan || !dismissKey || isDismissed(dismissKey, now()))
    return { banner: space.dialog || caches.dialog ? dialogs : null, diskCovered: false }

  const busy = moving || runtimeControl?.selectDisabled === true || Boolean(runtimeControl?.confirm)
  const diskCovered = plan.pressure.reasons.includes('disk')

  const executeMove = async (target: HandoffTarget) => {
    const onSelect = runtimeControl?.onSelect

    if (!onSelect || inFlightRef.current || moving || runtimeControl?.selectDisabled) return
    inFlightRef.current = true
    setMoving(true)
    setConfirmingTargetId(null)
    try {
      await Promise.resolve(onSelect(target.runtimeId, target.access))
    } catch {
      toast.error(
        t('Could not move this conversation'),
        t('The conversation stayed on {name}. Try again when you are ready.', {
          name: plan.deviceName,
        }),
      )
    } finally {
      inFlightRef.current = false
      setMoving(false)
    }
  }

  const handleMoveClick = (target: HandoffTarget) => {
    if (busy || inFlightRef.current) return
    if (plan.requiresLocalConfirmation && confirmingTargetId !== target.runtimeId) {
      setConfirmingTargetId(target.runtimeId)

      return
    }
    void executeMove(target)
  }

  return {
    diskCovered,
    banner: (
      <>
        <PressureHandoffBanner
          plan={plan}
          onSeeSpace={diskCovered ? space.see : undefined}
          onFreeSpace={diskCovered ? caches.clear : undefined}
          busy={busy}
          confirming={plan.bestTarget !== null && confirmingTargetId === plan.bestTarget.runtimeId}
          onMove={handleMoveClick}
          onCancelConfirm={() => setConfirmingTargetId(null)}
          onDismiss={() => {
            setConfirmingTargetId(null)
            if (diskCovered && disk && device) dismissDisk(device.deviceId, disk.percent)
            dismissedUntil.set(dismissKey, now() + PRESSURE_DISMISS_TTL_MS)
            setDismissRevision((rev) => rev + 1)
          }}
        />
        {dialogs}
      </>
    ),
  }
}

export function PressureHandoffBanner({
  plan,
  busy,
  confirming,
  onMove,
  onCancelConfirm,
  onDismiss,
  onSeeSpace,
  onFreeSpace,
}: {
  plan: PressureHandoffPlan
  busy: boolean
  confirming: boolean
  onMove: (target: HandoffTarget) => void
  onCancelConfirm: () => void
  onDismiss: () => void
  /** The person's own Mac with a full disk: opens the Maintenance Bot. */
  onSeeSpace?: () => void
  /** A cloud computer the person manages: asks before clearing its caches. */
  onFreeSpace?: () => void
}) {
  const titleId = useId()
  const { pressure, bestTarget, deviceName } = plan
  const targetName = bestTarget?.deviceLabel ?? bestTarget?.label ?? ''
  const Icon = pressure.memoryBlocked ? MemoryStick : TriangleAlert
  const iconTone = pressure.memoryBlocked ? 'text-error' : 'text-warning'

  return (
    <div
      role="region"
      aria-labelledby={titleId}
      data-composer-overlay=""
      className="mb-2 flex flex-wrap items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
    >
      <Icon aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 ${iconTone}`} strokeWidth={2} />
      <div className="min-w-48 flex-1 break-words">
        <div id={titleId} className="text-[12.5px] font-medium text-main">
          {t('Pressure on {name}: {reasons}', {
            name: deviceName,
            reasons: pressureReasonsText(pressure),
          })}
        </div>
        <div className="text-[12px] text-secondary">
          {confirming && bestTarget
            ? t(
                'Unsynced local files will not move with this conversation. Continue moving to {name}?',
                { name: targetName },
              )
            : bestTarget
              ? bestTarget.memoryPercent !== null
                ? t('{name} has spare capacity ({percent}% RAM).', {
                    name: targetName,
                    percent: String(bestTarget.memoryPercent),
                  })
                : t('{name} is available to continue this conversation.', { name: targetName })
              : t('No other healthy machine is available to move this conversation right now.')}
          {!confirming && pressure.memoryBlocked && pressure.heaviestSession
            ? ` ${t('Heaviest session: {session}.', { session: pressure.heaviestSession.label })}`
            : ''}
        </div>
      </div>
      <div className="ms-auto flex max-w-full flex-wrap items-center justify-end gap-1.5">
        {onSeeSpace && !confirming && (
          <Button size="sm" variant="secondary" onClick={onSeeSpace}>
            {t('See space')}
          </Button>
        )}
        {onFreeSpace && !confirming && (
          <Button size="sm" variant="secondary" onClick={onFreeSpace}>
            {t('Free space')}
          </Button>
        )}
        {bestTarget &&
          (confirming ? (
            <>
              <Button size="sm" variant="secondary" disabled={busy} onClick={onCancelConfirm}>
                {t('Cancel')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() => onMove(bestTarget)}
              >
                {busy ? t('Moving…') : t('Move anyway')}
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onMove(bestTarget)}
            >
              {busy ? t('Moving…') : t('Move to {name}', { name: targetName })}
            </Button>
          ))}
        <IconButton
          size="sm"
          label={t('Dismiss')}
          disabled={busy}
          icon={<X aria-hidden strokeWidth={2} />}
          onClick={onDismiss}
        />
      </div>
    </div>
  )
}
