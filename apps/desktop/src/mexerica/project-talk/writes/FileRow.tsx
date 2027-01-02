// One file of a list: ticked or not, its name, why, and the way to its difference.
import { Checkbox } from '../../../components/ui/checkbox'
import { INLINE_LINK } from '../../../components/ui/inline-link'
import { t } from '../../../i18n'

export function FileRow({
  name,
  checked,
  onChecked,
  isNew = false,
  note,
  onView,
}: {
  name: string
  checked?: boolean
  /** Without it the row has no box. */
  onChecked?: (checked: boolean) => void
  isNew?: boolean
  note?: string
  onView?: () => void
}) {
  const blocked = checked !== undefined && !onChecked

  return (
    <li className={blocked ? 'project-writes-row blocked' : 'project-writes-row'}>
      {onChecked && <Checkbox aria-label={name} checked={checked} onCheckedChange={onChecked} />}
      {blocked && <Checkbox aria-label={name} checked={false} disabled />}
      <code dir="ltr">{name}</code>
      {isNew && <span className="project-writes-tag">{t('new|file')}</span>}
      {note && <span className="project-writes-note">{note}</span>}
      {onView && (
        <button type="button" className={`${INLINE_LINK} project-writes-view`} onClick={onView}>
          {t('View change')}
        </button>
      )}
    </li>
  )
}
