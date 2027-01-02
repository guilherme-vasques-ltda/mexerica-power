// One confirmation for a whole request, which only the person who asked sees, on their computer.
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { ChangeModal } from './ChangeModal'
import { diffRows } from './diff'
import { FileRow } from './FileRow'
import { warningNote } from './notes'

import type { ProjectChange, ProjectRequest } from '../../../../shared/mexerica/project-writes'

const filesTitle = (n: number) =>
  n === 1
    ? t('The project’s Agent wants to change 1 file')
    : t('The project’s Agent wants to change {n} files', { n })

export function RequestCard({
  request,
  projectName,
  what,
  busy,
  onSave,
  onRefuse,
}: {
  request: ProjectRequest
  projectName: string
  /** The Agent's own first sentence about the change. */
  what: string
  busy: boolean
  onSave: (chosen: ProjectChange[]) => void
  onRefuse: () => void
}) {
  const files = request.changes.map((change) => {
    const { large } = diffRows(change.before, change.after)

    return { change, large, careful: large || change.warnings.length > 0 }
  })
  const [ticked, setTicked] = useState(
    () => new Set(files.filter((one) => !one.careful).map((one) => one.change.key)),
  )
  const [viewing, setViewing] = useState<ProjectChange | null>(null)
  const live = files.filter((one) => !one.change.stale)
  const chosen = live.filter((one) => ticked.has(one.change.key)).map((one) => one.change)
  const row = ({ change, large }: (typeof files)[number]) => (
    <FileRow
      key={change.key}
      name={change.key}
      isNew={change.kind === 'new'}
      checked={ticked.has(change.key)}
      onChecked={(on) =>
        setTicked((held) => {
          const next = new Set(held)

          if (on) next.add(change.key)
          else next.delete(change.key)

          return next
        })
      }
      note={warningNote(change.warnings, large)}
      onView={() => setViewing(change)}
    />
  )
  const plain = live.filter((one) => !one.careful)
  const careful = live.filter((one) => one.careful)
  const stale = files.filter((one) => one.change.stale)

  return (
    <section className="project-writes-card" aria-label={filesTitle(files.length)}>
      <h3>{filesTitle(files.length)}</h3>
      <p className="project-writes-sub">
        {t('{project} · on your computer', { project: projectName })}
      </p>
      {what && <p dir="auto">{what}</p>}
      {plain.length > 0 && <ul className="project-writes-list">{plain.map(row)}</ul>}
      {careful.length > 0 && (
        <div className="project-writes-warn">
          <p>
            {careful.some((one) => one.change.warnings.includes('runs'))
              ? t('Tick only after reading: they can run commands on your computer')
              : t('Tick only after reading')}
          </p>
          <ul>{careful.map(row)}</ul>
        </div>
      )}
      {stale.length > 0 && (
        <ul className="project-writes-warn">
          {stale.map(({ change }) => (
            <FileRow
              key={change.key}
              name={change.key}
              note={t('Left out: the file changed while the request was waiting')}
            />
          ))}
        </ul>
      )}
      <p className="project-writes-sub">
        {t('These warnings look at the best known kinds of file. Read each change before saving.')}
      </p>
      <p className="project-writes-sub">
        {t(
          'Saving keeps the changes in the project’s copy on this computer. Your folder only changes if you later choose “Bring into my folder”. Nothing goes to GitHub.',
        )}
      </p>
      <div className="project-writes-actions">
        <Button size="sm" variant="secondary" disabled={busy} onClick={onRefuse}>
          {t('Refuse')}
        </Button>
        <Button size="sm" disabled={busy || !chosen.length} onClick={() => onSave(chosen)}>
          {chosen.length === 0
            ? t('Save')
            : chosen.length === 1
              ? t('Save 1 file')
              : t('Save {n} files', { n: chosen.length })}
        </Button>
      </div>
      {viewing && <ChangeModal file={viewing} onClose={() => setViewing(null)} />}
    </section>
  )
}
