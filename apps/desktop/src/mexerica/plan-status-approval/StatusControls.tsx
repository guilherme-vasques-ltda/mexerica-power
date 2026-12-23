import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { useRef, useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast, toastManager } from '../../components/ui/toast'
import { t } from '../../i18n'

import { localExpiration } from './format'

import type { StatusAnswer, StatusRule } from './contract'

const values = ['once', 'sevenDays'] as const

export function StatusControls({
  decide,
  pending,
  sevenDaysUntil,
}: {
  decide: (answer: StatusAnswer) => Promise<void>
  pending: boolean
  /** Absent once the server no longer takes seven days for this request. */
  sevenDaysUntil?: number
}) {
  const [picked, setDuration] = useState<Exclude<StatusAnswer, 'deny'>>('once')
  const duration = sevenDaysUntil === undefined ? 'once' : picked
  const labels = { once: t('Only this time'), sevenDays: t('7 days') }

  return (
    <>
      <RadioGroup
        value={duration}
        onValueChange={setDuration}
        aria-label={t('Authorization duration')}
        disabled={pending}
        className="mt-3 flex flex-wrap gap-2"
      >
        {values.slice(0, sevenDaysUntil === undefined ? 1 : 2).map((value) => (
          <Radio.Root
            key={value}
            value={value}
            className="rounded-md border border-line-control px-2.5 py-1.5 text-xs text-secondary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:border-line-focus data-[checked]:bg-state-selected data-[checked]:text-main"
          >
            {labels[value]}
          </Radio.Root>
        ))}
      </RadioGroup>
      {duration === 'sevenDays' && sevenDaysUntil !== undefined && (
        <p className="mt-1.5 text-xs text-secondary">
          {t('Expected expiry: {date}', { date: localExpiration(sevenDaysUntil) })}
        </p>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Button size="sm" type="button" disabled={pending} onClick={() => void decide(duration)}>
          {t('Confirm')}
        </Button>
        <Button
          size="sm"
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() => void decide('deny')}
        >
          {t('Deny')}
        </Button>
      </div>
    </>
  )
}

export type StatusRules = { rules: StatusRule[]; revoke: (id: string) => Promise<boolean> }

export function StatusRulesList({ rules, revoke }: StatusRules) {
  const [selected, setSelected] = useState<string | null>(null)
  const failedRevokeToast = useRef<string | undefined>(undefined)

  async function confirmRevocation() {
    if (selected === null) return
    if (failedRevokeToast.current) toastManager.close(failedRevokeToast.current)
    try {
      if (await revoke(selected)) toast.success(t('Authorization revoked'))
      else failedRevokeToast.current = toast.error(t('Could not revoke authorization'))
    } catch (error: unknown) {
      failedRevokeToast.current = toast.apiError(t('Could not revoke authorization'), error)
    }
  }

  return (
    <div className="space-y-2">
      <h3 className="text-xs font-semibold text-main">{t('Plan progress authorizations')}</h3>
      {rules.length === 0 && (
        <p className="text-xs text-secondary">{t('No active authorizations')}</p>
      )}
      {rules.map((rule) => (
        <div
          key={rule.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-control px-2.5 py-2"
        >
          <div>
            <p className="text-xs text-main">{t('Plan {number}', { number: rule.planRef })}</p>
            <p className="mt-0.5 text-xs text-secondary">
              {t('Valid until {date}', { date: localExpiration(rule.expiresAt) })}
            </p>
          </div>
          <Button
            size="sm"
            type="button"
            variant="ghost"
            disabled={selected !== null}
            onClick={() => setSelected(rule.id)}
          >
            {t('Revoke')}
          </Button>
        </div>
      ))}
      <ConfirmDialog
        open={selected !== null}
        title={t('Revoke authorization?')}
        description={t('The bot will need your authorization to read this plan again.')}
        confirmLabel={t('Revoke')}
        destructive
        onConfirm={confirmRevocation}
        onClose={() => setSelected(null)}
      />
    </div>
  )
}
