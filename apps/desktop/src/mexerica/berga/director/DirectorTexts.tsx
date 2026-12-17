import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { fieldClass } from '../../../components/ui/input-group'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'

import { guardLabel } from './director-labels'
import { DIRECTOR_COMPACTION_STEPS, DIRECTOR_LIMIT_GUARDS, DIRECTOR_LIMITS } from './director-types'
import { NumberChoice } from './NumberChoice'

import type { DirectorLimitGuard, DirectorView } from './director-types'
import type { DirectorChange } from './useDirectorWrites'

/** An editable text with its save and its way back to the server's default (`null`). */
function EditableText({
  id,
  label,
  value,
  isDefault,
  max,
  rows,
  busy,
  onSave,
}: {
  id: string
  label: string
  value: string
  isDefault: boolean
  max: number
  rows: number
  busy: boolean
  onSave: (value: string | null) => void
}) {
  const [draft, setDraft] = useState(value)
  const changed = draft !== value && draft.trim().length > 0

  return (
    <section aria-labelledby={id} className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <h3 id={id} className="min-w-0 flex-1 text-[12.5px] font-semibold text-primary">
          {label}
        </h3>
        {isDefault && <span className="text-[11px] text-tertiary">{t('Default')}</span>}
      </div>
      <textarea
        aria-labelledby={id}
        className={`${fieldClass} resize-y py-2 text-[12.5px]`}
        value={draft}
        rows={rows}
        maxLength={max}
        disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
      />
      <div className="flex items-center gap-1.5">
        <Button
          size="xs"
          variant="secondary"
          disabled={busy || !changed}
          onClick={() => onSave(draft)}
        >
          {t('Save')}
        </Button>
        <Button size="xs" variant="ghost" disabled={busy || isDefault} onClick={() => onSave(null)}>
          {t('Back to default')}
        </Button>
        <span className="ml-auto text-[11px] tabular-nums text-tertiary">
          {draft.length}/{max}
        </span>
      </div>
    </section>
  )
}

/** The window's right side: the role, the wake message, compaction and the plan limit guard. */
export function DirectorTexts({
  view,
  busy,
  onSave,
}: {
  view: DirectorView
  busy: boolean
  onSave: (change: DirectorChange) => void
}) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <EditableText
        key={`role-${String(view.revision)}`}
        id="director-role"
        label={t('Role')}
        value={view.role}
        isDefault={view.roleIsDefault}
        max={DIRECTOR_LIMITS.role}
        rows={8}
        busy={busy}
        onSave={(role) => onSave({ role })}
      />
      <EditableText
        key={`wake-${String(view.revision)}`}
        id="director-wake-message"
        label={t('Wake message')}
        value={view.wakeMessage}
        isDefault={view.wakeMessageIsDefault}
        max={DIRECTOR_LIMITS.wakeMessage}
        rows={3}
        busy={busy}
        onSave={(wakeMessage) => onSave({ wakeMessage })}
      />
      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-primary">
        <span className="font-medium">{t('Automatic compaction')}</span>
        <NumberChoice
          key={view.compactionPercent}
          label={t('Automatic compaction')}
          inputLabel={t('Percent (30 to 95)')}
          value={view.compactionPercent}
          steps={DIRECTOR_COMPACTION_STEPS}
          min={DIRECTOR_LIMITS.compaction.min}
          max={DIRECTOR_LIMITS.compaction.max}
          format={(n) => `${String(n)}%`}
          busy={busy}
          onSave={(compactionPercent) => onSave({ compactionPercent })}
        />
        <span className="font-medium">{t('Limit guard')}</span>
        <AppSelect
          size="sm"
          ariaLabel={t('Limit guard')}
          value={view.limitGuard}
          disabled={busy}
          options={DIRECTOR_LIMIT_GUARDS.map((guard) => ({
            value: guard,
            label: guardLabel(guard),
          }))}
          onValueChange={(value) => onSave({ limitGuard: value as DirectorLimitGuard })}
        />
      </div>
      <p className="text-xs text-secondary">
        {t(
          'What it has seen is compacted past this share of its memory; the guard stops it before your plan’s limit.',
        )}
      </p>
    </div>
  )
}
