import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { AdminOnlyHint } from '../../views/settings/shared'

import { defaultGuide } from './defaultGuide'

import type { DelegationGuideView, GuideScope } from './contract'

/** One guide: its title, what it covers, and the text to read or edit. */
export function GuideBlock({
  teamId,
  scope,
  view,
  busy,
  onSave,
}: {
  teamId: string
  scope: GuideScope
  view: DelegationGuideView
  busy: boolean
  onSave: (scope: GuideScope, text: string | null) => void
}) {
  const saved = view[scope]
  const team = scope === 'team'
  const value = saved?.text ?? (team ? defaultGuide() : '')
  const [draft, setDraft] = useState(value)
  const changed = draft !== value && draft.trim().length > 0
  const id = `delegation-guide-${scope}`
  const readOnly = team && !view.canEditTeam

  return (
    <section
      aria-labelledby={id}
      className="space-y-2 rounded-lg border border-line-control bg-surface p-4"
    >
      <div className="flex items-center gap-2">
        <h3 id={id} className="min-w-0 flex-1 text-[13px] font-semibold text-primary">
          {team ? t('Team guide') : t('Your guide')}
        </h3>
        {team && !saved && <span className="text-[11px] text-tertiary">{t('Default')}</span>}
      </div>
      <p className="text-[12px] text-secondary">
        {team
          ? t('Applies to everyone on the team.')
          : t('Only for you. When it exists, it applies instead of the team guide.')}
      </p>
      {readOnly ? (
        <>
          <p className="whitespace-pre-wrap rounded-md bg-surface-sunken px-3 py-2 text-[12.5px] text-main">
            {value}
          </p>
          <AdminOnlyHint teamId={teamId} />
        </>
      ) : (
        <>
          <textarea
            aria-labelledby={id}
            className={`${fieldClass} resize-y py-2 text-[12.5px]`}
            value={draft}
            rows={6}
            maxLength={view.maxLength}
            disabled={busy}
            placeholder={team ? undefined : t('No guide of your own: the team guide applies.')}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="flex items-center gap-1.5">
            <Button
              size="xs"
              variant={changed ? 'primary' : 'secondary'}
              disabled={busy || !changed}
              onClick={() => onSave(scope, draft)}
            >
              {t('Save guide')}
            </Button>
            <Button
              size="xs"
              variant="ghost"
              disabled={busy || !saved}
              onClick={() => onSave(scope, null)}
            >
              {team ? t('Restore default') : t("Use the team's")}
            </Button>
            <span className="ml-auto text-[11px] tabular-nums text-tertiary">
              {draft.length}/{view.maxLength}
            </span>
          </div>
        </>
      )}
    </section>
  )
}
