// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { newRule, PER_DAY, ruleReady, STEPS } from './auto-rule'

import type { AutoRule, SpendUnit } from './contract'

const numberOrUndefined = (value: string) => (value.trim() === '' ? undefined : Number(value))

/** Under a Bot that may send: whether its plans go without the card, and the caps they stay in. */
export function AutoRuleFields({
  bot,
  unit,
  acuLimit,
  rule,
  disabled,
  onChange,
}: {
  bot: string
  unit: SpendUnit
  acuLimit?: number
  rule?: AutoRule
  disabled: boolean
  onChange: (rule: AutoRule | undefined) => void
}) {
  const blocked = unit === 'acu' && acuLimit === undefined
  const number = (
    label: string,
    value: number | undefined,
    range: { min: number; max?: number },
    patch: (n: number | undefined) => Partial<AutoRule>,
    step = 1,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={range.min}
        max={range.max}
        step={step}
        value={value ?? ''}
        disabled={disabled}
        onChange={(event) =>
          rule && onChange({ ...rule, ...patch(numberOrUndefined(event.target.value)) })
        }
      />
    </label>
  )

  return (
    <div className="plugin-auto-rule">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm">{t('Send without my confirmation')}</span>
        <Switch
          checked={Boolean(rule)}
          disabled={disabled || (blocked && !rule)}
          label={t('Send without my confirmation for {bot}', { bot })}
          onChange={(on) => onChange(on ? newRule() : undefined)}
        />
      </div>
      {blocked && !rule && (
        <p className="text-xs text-secondary">
          {t(
            'Needs an ACU limit on this connection. Connect it again with a limit to turn this on.',
          )}
        </p>
      )}
      {rule && (
        <>
          <div className="plugin-auto-fields">
            {number(t('Steps per plan'), rule.maxSteps, STEPS, (n) => ({ maxSteps: n ?? 0 }))}
            {number(t('Send limit per day'), rule.maxPerDay, PER_DAY, (n) => ({
              maxPerDay: n ?? 0,
            }))}
            {unit === 'credits' &&
              number(
                t('Credit cap per task'),
                rule.spendLimit,
                { min: 0.01, max: 100_000 },
                (n) => ({ spendLimit: n }),
                0.01,
              )}
          </div>
          <p className="text-xs text-secondary">
            {t(
              'Steps count the whole plan. The send limit counts each step sent in the last 24 hours.',
            )}
          </p>
          <p className="text-xs text-secondary">
            {unit === 'acu'
              ? t('Each task stops at {count} ACU, the limit of this connection.', {
                  count: acuLimit ?? 0,
                })
              : t(
                  'Mexerica stops the task once it passes the cap, or when its spending cannot be read.',
                )}
          </p>
          {!ruleReady(unit, rule, acuLimit) && (
            <p className="text-xs text-warning">{t('Fill in every limit to save.')}</p>
          )}
          <p className="text-xs text-secondary">
            {t(
              'Only plans you ask for in the chat go on their own. Triggers, voice, other channels and stopping a task still wait for you.',
            )}
          </p>
        </>
      )}
    </div>
  )
}
