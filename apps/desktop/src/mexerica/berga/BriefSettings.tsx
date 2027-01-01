import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { MoreOptions } from '../settings/MoreOptions'

import { computerZone, minuteOptions, sourceName, sourceStateLabel } from './brief-model'
import { BRIEF_SOURCES } from './contract'
import { LearnedRules } from './LearnedRules'

import type { Brief, BriefPreferences } from './contract'

/** What BERGA may read for notices, the daily summary and the quiet hours. */
export function BriefSettings({
  brief,
  pending,
  onChange,
  onUndoRule,
}: {
  brief: Brief
  pending: boolean
  onChange: (change: Partial<BriefPreferences>) => void
  onUndoRule: (id: string) => void
}) {
  const { preferences } = brief
  const zone = computerZone()

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line-control/70 p-3 text-[12.5px]">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-primary">{t('Daily summary')}</p>
          <p className="text-secondary">
            {t('Your tasks of the day, without AI. Shown less often while unread.')}
          </p>
        </div>
        <Switch
          checked={preferences.digest}
          disabled={pending}
          label={t('Daily summary')}
          onChange={(digest) => onChange({ digest })}
        />
      </div>
      {preferences.digest && preferences.keepDaily !== undefined && (
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="font-medium text-primary">{t('Keep daily')}</p>
            <p className="text-secondary">{t('The summary comes every day, even unread.')}</p>
          </div>
          <Switch
            checked={preferences.keepDaily}
            disabled={pending}
            label={t('Keep daily')}
            onChange={(keepDaily) => onChange({ keepDaily })}
          />
        </div>
      )}
      <div>
        <p className="font-medium text-primary">{t('Quiet hours')}</p>
        <div className="mt-1 flex items-center gap-2">
          <AppSelect
            size="sm"
            ariaLabel={t('Quiet hours start')}
            value={String(preferences.quietStart)}
            options={minuteOptions(preferences.quietStart)}
            disabled={pending}
            onValueChange={(value) => onChange({ quietStart: Number(value) })}
          />
          <span className="text-secondary">{t('to')}</span>
          <AppSelect
            size="sm"
            ariaLabel={t('Quiet hours end')}
            value={String(preferences.quietEnd)}
            options={minuteOptions(preferences.quietEnd)}
            disabled={pending}
            onValueChange={(value) => onChange({ quietEnd: Number(value) })}
          />
        </div>
        {preferences.quietStart === preferences.quietEnd && (
          <p className="mt-1 text-secondary">{t('Same start and end: no quiet hours.')}</p>
        )}
        <p className="mt-1 text-secondary">
          {t('Time zone')}: {preferences.timeZone || t('Not set')}
          {zone && zone !== preferences.timeZone && (
            <Button
              size="xs"
              variant="ghost"
              className="ml-1"
              disabled={pending}
              onClick={() => onChange({ timeZone: zone })}
            >
              {t('Use {zone}', { zone })}
            </Button>
          )}
        </p>
      </div>
      <MoreOptions>
        <div>
          <p className="font-medium text-primary">{t('Sources Berga may read for notices')}</p>
          <p className="text-secondary">
            {t('Off until you turn them on. Nothing is sent or answered.')}
          </p>
          <ul className="mt-1 flex flex-col">
            {BRIEF_SOURCES.map((source) => (
              <li key={source} className="flex min-h-8 items-center justify-between gap-3">
                <span className="min-w-0">
                  <span className="text-primary">{sourceName(source)}</span>
                  <span className="text-tertiary">
                    {' '}
                    · {sourceStateLabel(brief.sources[source])}
                  </span>
                </span>
                <Switch
                  checked={preferences[source]}
                  disabled={pending}
                  label={sourceName(source)}
                  onChange={(on) => {
                    const change: Partial<BriefPreferences> = {}

                    change[source] = on
                    onChange(change)
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p className="font-medium text-primary">{t('Focus')}</p>
          <p className="text-secondary">
            {t('Holds notices that are not urgent until you leave focus.')}
          </p>
        </div>
        {brief.learned && (
          <LearnedRules rules={brief.learned} pending={pending} onUndo={onUndoRule} />
        )}
      </MoreOptions>
    </div>
  )
}
