import { isMeasured } from '../../../shared/mexerica/disk-space'
import { Checkbox } from '../../components/ui/checkbox'
import { ModalEmpty } from '../dialog/ModalLayout'

import { cleanupText } from './cleanup-texts'
import { maintenanceText as text } from './texts'
import { useUnsentFolders } from './use-maintenance'

import type { DiskItem, DiskReport, DiskVerdict } from '../../../shared/mexerica/disk-space'
import type { AgentDevice } from '../../api/device-types'
import type { CleanupState } from './use-cleanup'

const ORDER: DiskVerdict[] = ['again', 'recent', 'ask']

export type Device = Pick<AgentDevice, 'deviceId' | 'label'>

export function SpaceReport({
  report,
  device,
  cleaning,
}: {
  report: DiskReport
  device: Device
  cleaning: CleanupState
}) {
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
                <li key={item.id} className="flex items-start gap-2">
                  <CleanupMark id={item.id} cleaning={cleaning} />
                  <span className="min-w-0 flex-1">
                    <span className="block">{text.area(item.id)}</span>
                    <span className="block text-[12px] text-tertiary">{text.age(item)}</span>
                    <ReadyPart item={item} ready={cleaning.ready[item.id]} />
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
      {cleaning.elsewhere && report.items.some(({ verdict }) => verdict === 'again') && (
        <p className="text-secondary">{cleanupText.there(device.label)}</p>
      )}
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

/** Only what the app can remove safely has a box; everything else keeps its place without one. */
function CleanupMark({ id, cleaning }: { id: DiskItem['id']; cleaning: CleanupState }) {
  if (Object.keys(cleaning.ready).length === 0) return null
  if (!cleaning.ready[id]) return <span aria-hidden className="w-4 shrink-0" />

  return (
    <Checkbox
      className="mt-0.5"
      aria-label={cleanupText.mark(id)}
      checked={cleaning.marked.has(id)}
      disabled={cleaning.cleanup.isPending}
      onCheckedChange={(on) => cleaning.mark(id, on)}
    />
  )
}

function ReadyPart({ item, ready }: { item: DiskItem; ready: number | undefined }) {
  const line = ready === undefined ? undefined : cleanupText.part(item, ready)

  return line ? <span className="block text-[12px] tabular-nums text-tertiary">{line}</span> : null
}
