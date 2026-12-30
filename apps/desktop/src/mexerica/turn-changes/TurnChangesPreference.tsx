// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch.tsx'
import { t } from '../../i18n/index.ts'

import { DeliverablesReviewPreference } from '../projects-area/deliverables/DeliverablesReviewPreference'

import { setTurnChangesEnabled, useTurnChangesEnabled } from './preference.ts'

/** Appearance group: whether the worktree panel "What the Bot changed" is available. */
export function TurnChangesPreference() {
  const enabled = useTurnChangesEnabled()
  const description = t('Shows what the Bot changed in each task.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('Projects')}</legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={enabled} onChange={setTurnChangesEnabled} />
      </div>
      <DeliverablesReviewPreference />
    </fieldset>
  )
}
