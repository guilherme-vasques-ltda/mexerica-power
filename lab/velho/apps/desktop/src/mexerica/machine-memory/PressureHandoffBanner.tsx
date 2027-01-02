// MEP-1209: discreet banner above the composer when an open conversation's host is under live
// memory, disk, or CPU pressure, offering an explicit move to a healthy runtime when one exists.
import { MemoryStick, TriangleAlert, X } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'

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
import { ComposerNotice } from '../composer-notice/ComposerNotice'
import { moveKey, readMove, subscribeMoves } from '../conversation-move/moveStore'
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
    diskSnoozed: device && disk ? diskSnoozed(device.deviceId, disk.percent) : false,
  })
  const dismissKey = plan ? pressureDismissKey(sessionId, plan.pressure.deviceId) : null
  const [, setDismissRevision] = useState(0)
  const [moving, setMoving] = useState(false)
  const inFlightRef = useRef(false)
  // A move in progress has its own notice in this spot.
  const moveId = moveKey(runtimeControl?.teamId, sessionId)
  const move = useSyncExternalStore(
    subscribeMoves,
    () => readMove(moveId),
    () => readMove(moveId),
  )

  if (!plan || !dismissKey || move || isDismissed(dismissKey, now()))
    return { banner: space.dialog || caches.dialog ? dialogs : null, diskCovered: false }

  const busy = moving || runtimeControl?.selectDisabled === true || Boolean(runtimeControl?.confirm)
  const diskCovered = plan.pressure.reasons.includes('disk')

  const executeMove = async (target: HandoffTarget) => {
    const onSelect = runtimeControl?.onSelect

    if (!onSelect || inFlightRef.current || busy) return
    inFlightRef.current = true
    setMoving(true)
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

  return {
    diskCovered,
    banner: (
      <>
        <PressureHandoffBanner
          plan={plan}
          onSeeSpace={diskCovered ? space.see : undefined}
          onFreeSpace={diskCovered ? caches.clear : undefined}
          busy={busy}
          onMove={(target) => void executeMove(target)}
          onDismiss={() => {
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
  onMove,
  onDismiss,
  onSeeSpace,
  onFreeSpace,
}: {
  plan: PressureHandoffPlan
  busy: boolean
  onMove: (target: HandoffTarget) => void
  onDismiss: () => void
  /** The person's own Mac with a full disk: opens the Maintenance Bot. */
  onSeeSpace?: () => void
  /** A cloud computer the person manages: asks before clearing its caches. */
  onFreeSpace?: () => void
}) {
  const { pressure, bestTarget, deviceName } = plan
  const targetName = bestTarget?.deviceLabel ?? bestTarget?.label ?? ''

  return (
    <ComposerNotice
      icon={pressure.memoryBlocked ? MemoryStick : TriangleAlert}
      tone={pressure.memoryBlocked ? 'error' : 'warning'}
      title={t('Pressure on {name}: {reasons}', {
        name: deviceName,
        reasons: pressureReasonsText(pressure),
      })}
      actions={
        <>
          {onSeeSpace && (
            <Button size="sm" variant="secondary" onClick={onSeeSpace}>
              {t('See space')}
            </Button>
          )}
          {onFreeSpace && (
            <Button size="sm" variant="secondary" onClick={onFreeSpace}>
              {t('Free space')}
            </Button>
          )}
          {bestTarget && (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onMove(bestTarget)}
            >
              {busy ? t('Moving…') : t('Move to {name}', { name: targetName })}
            </Button>
          )}
          <IconButton
            size="sm"
            label={t('Dismiss')}
            disabled={busy}
            icon={<X aria-hidden strokeWidth={2} />}
            onClick={onDismiss}
          />
        </>
      }
    >
      {bestTarget
        ? bestTarget.memoryPercent !== null
          ? t('{name} has spare capacity ({percent}% RAM).', {
              name: targetName,
              percent: String(bestTarget.memoryPercent),
            })
          : t('{name} is available to continue this conversation.', { name: targetName })
        : t('No other healthy machine is available to move this conversation right now.')}
      {pressure.memoryBlocked && pressure.heaviestSession
        ? ` ${t('Heaviest session: {session}.', { session: pressure.heaviestSession.label })}`
        : ''}
    </ComposerNotice>
  )
}
