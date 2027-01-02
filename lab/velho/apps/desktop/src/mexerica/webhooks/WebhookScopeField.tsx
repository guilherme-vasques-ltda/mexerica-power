import { t } from '../../i18n'

import type { WebhookScope } from '../../types/webhooks'

/** Radio selector for session-bound vs team-wide outbound webhook delivery scope. */
export function WebhookScopeField({
  scope,
  onChange,
}: {
  scope: WebhookScope
  onChange: (scope: WebhookScope) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">{t('Scope')}</legend>
      <div className="space-y-2">
        <label className="flex items-start gap-2.5">
          <input
            type="radio"
            name="webhook-scope"
            checked={scope === 'session'}
            onChange={() => onChange('session')}
            className="mt-1"
          />
          <span className="text-[12.5px]">
            <span className="text-main">{t('Session-bound (default)')}</span>
            <span className="block text-tertiary">
              {t(
                'Only conversations started through the Mexerica API that name this webhook (and their Tasks).',
              )}
            </span>
          </span>
        </label>
        <label className="flex items-start gap-2.5">
          <input
            type="radio"
            name="webhook-scope"
            checked={scope === 'team'}
            onChange={() => onChange('team')}
            className="mt-1"
          />
          <span className="text-[12.5px]">
            <span className="text-main">{t('Team-wide')}</span>
            <span className="block text-tertiary">
              {t(
                'All conversations shared with you in this team, excluding private chats and other members’ Bots.',
              )}
            </span>
          </span>
        </label>
      </div>
    </fieldset>
  )
}
