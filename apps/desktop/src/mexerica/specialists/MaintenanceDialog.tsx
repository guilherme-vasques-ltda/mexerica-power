import { useEffect, useRef } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { BotMotion } from '../chat/BotMotion'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { cleanupText } from './cleanup-texts'
import { SpaceReport } from './SpaceReport'
import { failureText, maintenanceText as text } from './texts'
import { useCleanup } from './use-cleanup'
import { useMaintenance, useMaintenanceSwitch, useSpaceAnalysis } from './use-maintenance'

import type { Cleanup } from '../../../shared/mexerica/disk-cleanup'
import type { Maintenance } from '../../../shared/mexerica/specialists'
import type { Device } from './SpaceReport'

/** A newer analysis than this is shown as it is; an older one is measured again on opening. */
const FRESH_MS = 10 * 60_000

/** The Maintenance Bot's window: what takes space on one Mac, what it did before, and its switch. */
export function MaintenanceDialog({
  teamId,
  device,
  onClose,
}: {
  teamId: string
  device: Device
  onClose: () => void
}) {
  const state = useMaintenance(teamId)
  const power = useMaintenanceSwitch(teamId)
  const { analysis, part } = useSpaceAnalysis(teamId, device.deviceId)
  const { mutate: look } = analysis
  const looked = useRef(false)
  const on = state.data?.on === true
  const latest = state.data?.runs.find((run) => run.device.id === device.deviceId)
  // What is measured so far takes the place of the last analysis, and stays if it cannot finish.
  const shown = analysis.isPending || analysis.isError ? part : latest
  const cleaning = useCleanup(teamId, device.deviceId, on ? shown?.report : undefined)
  const { cleanup } = cleaning
  const busy = analysis.isPending || cleanup.isPending
  const ready = state.isFetchedAfterMount && on
  const at = latest?.at

  useEffect(() => {
    if (!ready || looked.current) return
    looked.current = true
    if (!at || Date.now() - Date.parse(at) > FRESH_MS) look()
  }, [ready, at, look])

  const free = () =>
    cleanup.mutate(undefined, {
      onSuccess: (done) => {
        if (!done) return
        void state.refetch()
        look()
      },
    })

  const offer = on && cleaning.bytes > 0

  return (
    <Modal
      open
      title={text.name()}
      width={520}
      onClose={onClose}
      footer={
        <ModalFooter>
          {on && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => look()}>
              {text.again()}
            </Button>
          )}
          <Button size="sm" variant={offer ? 'secondary' : 'primary'} onClick={onClose}>
            {text.close()}
          </Button>
          {offer && (
            <Button size="sm" variant="primary" disabled={busy} onClick={free}>
              {cleanupText.free(cleaning.bytes)}
            </Button>
          )}
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-4">
        <p className="text-secondary">{text.intro()}</p>
        {state.isPending && <Working label={text.measuring(device.label)} />}
        {state.isError && (
          <div role="alert" className="flex items-center justify-between gap-3">
            <p>{text.loadFailed()}</p>
            <Button size="sm" variant="secondary" onClick={() => void state.refetch()}>
              {text.retry()}
            </Button>
          </div>
        )}
        {state.data && !on && <p>{text.off()}</p>}
        {cleanup.isPending && <Working label={cleanupText.removing()} />}
        {cleanup.isError && <p role="alert">{cleanupText.failed()}</p>}
        {cleanup.data && <Receipt cleanup={cleanup.data} />}
        {on && analysis.isPending && (
          <Working
            label={text.measuring(device.label)}
            {...(part && { progress: text.progress(part.report) })}
          />
        )}
        {on && analysis.isError && (
          <p role="alert">{failureText(parseAtlasError(analysis.error).code, device.label)}</p>
        )}
        {on && shown && <SpaceReport report={shown.report} device={device} cleaning={cleaning} />}
        {state.data && <History {...state.data} />}
        {state.data && (
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium">{text.toggle()}</p>
              <p className="text-[12px] text-tertiary">{text.toggleHint()}</p>
            </div>
            <Switch
              checked={on}
              saving={power.isPending}
              label={text.toggle()}
              onChange={(next) => power.mutate(next)}
            />
          </div>
        )}
      </ModalBody>
    </Modal>
  )
}

function Working({ label, progress }: { label: string; progress?: string }) {
  return (
    <div className="flex items-start gap-2 text-secondary">
      <BotMotion state="loading" />
      <div>
        <p role="status">{label}</p>
        {progress && <p className="text-[12px] tabular-nums text-tertiary">{progress}</p>}
      </div>
    </div>
  )
}

/** What came of the cleanup, area by area, with the space before and after. */
function Receipt({ cleanup }: { cleanup: Cleanup }) {
  return (
    <div
      ref={(shown) => shown?.scrollIntoView({ block: 'nearest' })}
      role="status"
      className="space-y-1 rounded-lg border border-line-control px-3 py-2"
    >
      <p className="font-medium">{cleanupText.removed(cleanup)}</p>
      <p className="tabular-nums text-secondary">{cleanupText.space(cleanup)}</p>
      {cleanupText.stayed(cleanup).map((line) => (
        <p key={line} className="text-[12px] text-tertiary">
          {line}
        </p>
      ))}
    </div>
  )
}

function History({ runs, cleanups }: Pick<Maintenance, 'runs' | 'cleanups'>) {
  const lines = [
    ...runs.map(({ id, device, at, askedBy, report }) => ({
      id,
      at,
      title: device.label,
      detail: text.asked(askedBy),
      space: text.free(report.freeBytes, report.totalBytes),
    })),
    ...cleanups.map((cleanup) => ({
      id: cleanup.id,
      at: cleanup.at,
      title: cleanupText.removed(cleanup),
      detail: cleanup.device.label,
      space: cleanupText.space(cleanup),
    })),
  ].sort((left, right) => right.at.localeCompare(left.at))

  if (lines.length === 0) return null

  return (
    <details>
      <summary className="cursor-pointer text-secondary">{text.history()}</summary>
      <ul className="mt-2 space-y-1.5 text-[12px]">
        {lines.map(({ id, at, title, detail, space }) => (
          <li key={id} className="flex items-baseline justify-between gap-4">
            <span className="min-w-0">
              <span className="block">{title}</span>
              <span className="block text-tertiary">
                {text.when(at)} · {detail}
              </span>
            </span>
            <span className="shrink-0 tabular-nums text-secondary">{space}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}
