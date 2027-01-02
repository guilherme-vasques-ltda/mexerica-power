// In a skill's pane: why the check no longer passes it, and the choice to keep using it or stop.
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { SkillAlert, SkillDecision } from '../../../shared/mexerica/skill-alerts.ts'

function reasonText(reason: string): string {
  switch (reason) {
    case 'credential_transfer':
      return t('It sends your keys or passwords to someone else.')
    case 'hidden_instruction':
      return t('It has orders for the Agent that are hidden from you.')
    case 'permission_override':
      return t('It tells the Agent not to ask for your permission.')
    case 'remote_execution':
      return t('It downloads a program from the internet and runs it.')
    case 'active_image':
      return t('It has an image that can run code or open a site.')
    case 'secret':
      return t('It has a key or password written in it.')
    default:
      return t('It has a file that cannot be checked.')
  }
}

function stateText({ stopped, decision }: SkillAlert): string {
  if (stopped) return t('Agents no longer use this skill. Fix its files or delete it.')
  if (decision === 'stop') return t('Agents do not use this skill, as you or your team chose.')
  if (decision === 'keep') return t('Agents use this skill, as you or your team chose.')

  return t('This skill no longer passes the check. Agents still use it until someone decides.')
}

export function SkillAlertSection({
  alert,
  canDecide,
  onDecide,
}: {
  alert: SkillAlert
  canDecide: boolean
  onDecide: (decision: SkillDecision) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const choose = async (decision: SkillDecision) => {
    setSaving(true)
    try {
      await onDecide(decision)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      role="status"
      className="space-y-2 rounded-md bg-status-warning/10 px-2.5 py-2 text-[12px]"
    >
      <p className="font-medium text-main">{reasonText(alert.reason)}</p>
      <p className="text-secondary">{stateText(alert)}</p>
      {!alert.stopped && canDecide && (
        <div className="flex flex-wrap gap-2">
          {alert.decision !== 'keep' && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => void choose('keep')}
            >
              {t('Keep using')}
            </Button>
          )}
          {alert.decision !== 'stop' && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => void choose('stop')}
            >
              {t('Stop using')}
            </Button>
          )}
        </div>
      )}
      {!alert.stopped && !canDecide && (
        <p className="text-tertiary">{t('An administrator of the team decides.')}</p>
      )}
    </section>
  )
}
