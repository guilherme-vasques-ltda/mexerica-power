import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { RESEARCH_SETTINGS_SECTION } from '../research/settings-nav.ts'

import { quickQuestionProblem } from './problems.ts'

import type { QuickQuestionOffer } from '../../../shared/mexerica/quick-question.ts'

/** The switch for this question, the service it would use and what it may spend. */
export function QuickQuestionResearch({
  research,
  checked,
  disabled,
  onChange,
  onOpenSettings,
}: {
  research: QuickQuestionOffer['research']
  checked: boolean
  disabled: boolean
  onChange: (next: boolean) => void
  onOpenSettings: (section: string) => void
}) {
  const { service, ready, problem, callsPerQuestion, callsPerDay } = research

  return (
    <div className="flex flex-col gap-1">
      <label className="flex w-fit items-center gap-2 text-main">
        <Switch
          label={t('Search the web')}
          checked={ready && checked}
          disabled={!ready || disabled}
          onChange={onChange}
        />
        {t('Search the web')}
      </label>
      {ready && service ? (
        <p className="text-xs text-secondary">
          {t('{service}: up to {calls} calls per question and {day} per day.', {
            service,
            calls: callsPerQuestion,
            day: callsPerDay,
          })}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          <p>
            {problem
              ? quickQuestionProblem(problem)
              : service
                ? t('Web research is not available right now.')
                : t('No research service is in use.')}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => onOpenSettings(RESEARCH_SETTINGS_SECTION)}
          >
            {t('Open Web research')}
          </Button>
        </div>
      )}
    </div>
  )
}
