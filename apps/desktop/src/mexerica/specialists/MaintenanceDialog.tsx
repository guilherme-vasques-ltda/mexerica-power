import { Loader2 } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { parseAtlasError } from '../../api/errors'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'

import { failureText, maintenanceText as text } from './texts'
import {
  useMaintenance,
  useMaintenanceSwitch,
  useSpaceAnalysis,
  useUnsentFolders,
} from './use-maintenance'

import { isMeasured } from '../../../shared/mexerica/disk-space'

import type { DiskItem, DiskReport, DiskVerdict } from '../../../shared/mexerica/disk-space'
import type { AgentDevice } from '../../api/device-types'
import type { MaintenanceRun } from '../../../shared/mexerica/specialists'

/** A newer analysis than this is shown as it is; an older one is measured again on opening. */
const FRESH_MS = 10 * 60_000
const ORDER: DiskVerdict[] = ['again', 'recent', 'ask']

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
  const ready = state.isFetchedAfterMount && on
  const at = latest?.at

  useEffect(() => {
    if (!ready || looked.current) return
    looked.current = true
    if (!at || Date.now() - Date.parse(at) > FRESH_MS) look()
  }, [ready, at, look])

  return (
    <Modal
      open
      title={text.name()}
      width={520}
      onClose={onClose}
      footer={
        <ModalFooter>
          {on && (
            <Button
              size="sm"
              variant="secondary"
              disabled={analysis.isPending}
              onClick={() => look()}
            >
              {text.again()}
            </Button>
          )}
          <Button size="sm" variant="primary" onClick={onClose}>
            {text.close()}
          </Button>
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
        {on && analysis.isPending && (
          <Working
            label={text.measuring(device.label)}
            {...(part && { progress: text.progress(part.report) })}
          />
        )}
        {on && analysis.isError && (
          <p role="alert">{failureText(parseAtlasError(analysis.error).code, device.label)}</p>
        )}
        {on && shown && <Report report={shown.report} device={device} />}
        {state.data && state.data.runs.length > 0 && <History runs={state.data.runs} />}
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
      <Loader2 aria-hidden className="mt-0.5 h-4 w-4 shrink-0 motion-safe:animate-spin" />
      <div>
        <p role="status">{label}</p>
        {progress && <p className="text-[12px] tabular-nums text-tertiary">{progress}</p>}
      </div>
    </div>
  )
}

type Device = Pick<AgentDevice, 'deviceId' | 'label'>

function Report({ report, device }: { report: DiskReport; device: Device }) {
  const folders = useUnsentFolders(device.deviceId, report.scan, isMeasured(report))

  return (
    <div className="space-y-4">
      <p className="text-[15px] font-medium tabular-nums">
        {text.free(report.freeBytes, report.totalBytes)}
      </p>
      {report.items.length === 0 && <ModalEmpty title={text.empty()} />}
      {ORDER.map((verdict) => {
        const items = report.items.filter((item) => item.verdict === verdict)

        if (items.length === 0) return null

        return (
          <section key={verdict} aria-label={text.verdict(verdict)}>
            <h3 className="font-medium">{text.verdict(verdict)}</h3>
            <p className="text-[12px] text-tertiary">{text.why(verdict)}</p>
            <ul className="mt-1.5 space-y-1.5">
              {items.map((item) => (
                <li key={item.id} className="flex items-baseline justify-between gap-4">
                  <span className="min-w-0">
                    <span className="block">{text.area(item.id)}</span>
                    <span className="block text-[12px] text-tertiary">{text.age(item)}</span>
                    {text.parts(item).map((line) => (
                      <span key={line} className="block text-[12px] tabular-nums text-tertiary">
                        {line}
                      </span>
                    ))}
                    <FolderDetails item={item} folders={folders?.[item.id]} device={device} />
                  </span>
                  <span className="shrink-0 tabular-nums text-secondary">{text.gain(item)}</span>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
      {report.unread.length > 0 && (
        <p className="text-[12px] text-tertiary">
          {text.unread(report.unread.map((id) => text.area(id)).join(', '))}
        </p>
      )}
    </div>
  )
}

/** What the counts mean in Git's words and, on the measured Mac itself, which folders they are. */
function FolderDetails({
  item: { parts },
  folders,
  device,
}: {
  item: DiskItem
  folders: string[] | undefined
  device: Device
}) {
  if (!parts || !(parts.unsent || parts.outside || parts.unsure)) return null

  return (
    <details className="mt-0.5 text-[12px] text-tertiary">
      <summary className="w-fit cursor-pointer text-secondary">{text.details()}</summary>
      <div className="mt-1 space-y-1">
        <p>{text.gitWords()}</p>
        {folders && (
          <>
            <p className="text-secondary">{text.unsentHere()}</p>
            <ul className="space-y-0.5">
              {folders.map((folder) => (
                <li key={folder} dir="ltr" className="text-start [overflow-wrap:anywhere]">
                  ~/{folder}
                </li>
              ))}
            </ul>
          </>
        )}
        {!folders && Boolean(parts.unsent) && <p>{text.unsentThere(device.label)}</p>}
      </div>
    </details>
  )
}

function History({ runs }: { runs: MaintenanceRun[] }) {
  return (
    <details>
      <summary className="cursor-pointer text-secondary">{text.history()}</summary>
      <ul className="mt-2 space-y-1.5 text-[12px]">
        {runs.map((run) => (
          <li key={run.id} className="flex items-baseline justify-between gap-4">
            <span className="min-w-0">
              <span className="block">{run.device.label}</span>
              <span className="block text-tertiary">
                {text.when(run.at)} · {text.asked(run.askedBy)}
              </span>
            </span>
            <span className="shrink-0 tabular-nums text-secondary">
              {text.free(run.report.freeBytes, run.report.totalBytes)}
            </span>
          </li>
        ))}
      </ul>
    </details>
  )
}
