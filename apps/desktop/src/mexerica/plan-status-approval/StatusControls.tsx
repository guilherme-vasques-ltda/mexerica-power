import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { localExpiration } from './format'

import type { StatusAnswer, StatusRule } from './contract'

const values = ['once', 'sevenDays'] as const

export function StatusControls({ decide }: { decide: (answer: StatusAnswer) => void }) {
  const [duration, setDuration] = useState<Exclude<StatusAnswer, 'deny'>>('once')
  const labels = { once: t('Only this time'), sevenDays: t('7 days') }

  return (
    <>
      <RadioGroup
        value={duration}
        onValueChange={setDuration}
        aria-label={t('Permission duration')}
        className="mt-3 flex flex-wrap gap-2"
      >
        {values.map((value) => (
          <Radio.Root
            key={value}
            value={value}
            className="rounded-md border border-line-control px-2.5 py-1.5 text-xs text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:border-line-focus data-[checked]:bg-state-selected data-[checked]:text-main"
          >
            {labels[value]}
          </Radio.Root>
        ))}
      </RadioGroup>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button size="sm" type="button" onClick={() => decide(duration)}>
          {t('Confirm')}
        </Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => decide('deny')}>
          {t('Deny')}
        </Button>
      </div>
    </>
  )
}

export type StatusRules = { rules: StatusRule[]; revoke: (id: string) => Promise<void> }

export function StatusRulesList({ rules, revoke }: StatusRules) {
  const [pending, setPending] = useState<string | null>(null)

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-main">{t('Plan status permissions')}</h3>
      {rules.length === 0 && <p className="text-xs text-secondary">{t('No active permissions')}</p>}
      {rules.map((rule) => (
        <div
          key={rule.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-control px-2.5 py-2"
        >
          <div>
            <p className="text-xs text-main">{t('Plan {number}', { number: rule.planRef })}</p>
            <p className="mt-0.5 text-xs text-secondary">
              {t('Expires: {date}', { date: localExpiration(rule.expiresAt) })}
            </p>
          </div>
          <Button
            size="sm"
            type="button"
            variant="ghost"
            disabled={pending !== null}
            onClick={() => {
              setPending(rule.id)
              void revoke(rule.id)
                .catch((error: unknown) => toast.apiError(t('Could not revoke permission'), error))
                .finally(() => setPending(null))
            }}
          >
            {t('Revoke')}
          </Button>
        </div>
      ))}
    </div>
  )
}
