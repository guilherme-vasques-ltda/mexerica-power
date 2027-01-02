// After the yes: where the result is, and the way to the person's folder.
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { BringModal } from './BringModal'
import { FileRow } from './FileRow'

import type { BringFile, BringList } from '../../../../shared/mexerica/project-writes'

const savedTitle = (n: number) =>
  n === 1
    ? t('1 file saved in the project’s copy')
    : t('{n} files saved in the project’s copy', { n })

export function SavedCard({
  list,
  dropped,
  busy,
  onOpen,
  onBring,
  onLook,
}: {
  list: BringList
  /** What the last yes left out. */
  dropped: string[]
  busy: boolean
  onOpen: () => void
  onBring: (chosen: BringFile[]) => Promise<void>
  /** Reads the folder again before it is shown. */
  onLook: () => Promise<unknown>
}) {
  const [bringing, setBringing] = useState(false)

  return (
    <section className="project-writes-card" aria-label={savedTitle(list.files.length)}>
      <h3>{savedTitle(list.files.length)}</h3>
      {list.files.length > 0 && (
        <ul className="project-writes-list">
          {list.files.map((file) => (
            <FileRow key={file.key} name={file.key} />
          ))}
        </ul>
      )}
      {dropped.length > 0 && (
        <ul className="project-writes-warn">
          {dropped.map((key) => (
            <FileRow
              key={key}
              name={key}
              note={t('Left out: the file changed while the request was waiting')}
            />
          ))}
        </ul>
      )}
      <p className="project-writes-sub">
        {t('Nothing was installed or run. Your folder has not changed yet.')}
      </p>
      {list.files.length > 0 && (
        <div className="project-writes-actions">
          <Button size="sm" variant="secondary" onClick={onOpen}>
            {t('Open the copy')}
          </Button>
          <Button size="sm" onClick={() => void onLook().then(() => setBringing(true))}>
            {t('Bring into my folder')}
          </Button>
        </div>
      )}
      {bringing && list.files.length > 0 && (
        <BringModal
          list={list}
          busy={busy}
          onClose={() => setBringing(false)}
          onBring={(chosen) => void onBring(chosen).then(() => setBringing(false))}
        />
      )}
    </section>
  )
}
