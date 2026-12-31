import { t } from '../../i18n'

import type { ProjectNote } from './contract'

/** Says that someone else changed or forgot the shared note this person is editing. */
export function EditedElsewhere({ opened, now }: { opened: ProjectNote; now?: ProjectNote }) {
  if (now && now.text === opened.text && now.kind === opened.kind) return null

  return (
    <div role="status" className="rounded-lg bg-surface-sunken p-2.5 text-[12px]">
      <p className="text-warning">
        {now
          ? t('This note changed elsewhere while you were writing. Choose which version stays.')
          : t('This note was deleted elsewhere')}
      </p>
      {now && (
        <p className="whitespace-pre-wrap break-words">
          {t('Current version')}: {now.text}
        </p>
      )}
    </div>
  )
}
