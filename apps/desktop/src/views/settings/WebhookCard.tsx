import {
  KeyRound as KeyRoundIcon,
  Pencil as PencilIcon,
  Send as SendIcon,
  ShieldCheck as ShieldCheckIcon,
  Trash2 as Trash2Icon,
} from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { UiIcon } from '../../components/ui/ui-icon'
import { t } from '../../i18n'

import type { TeamWebhook } from '../../types/webhooks'

function LastDelivery({ hook }: { hook: TeamWebhook }) {
  const last = hook.lastDelivery

  if (!last) return <>{t('No deliveries yet.')}</>
  const when = new Date(last.at).toLocaleString()

  return last.ok ? (
    <>
      {t('Last delivery succeeded {when} (HTTP {status}).', { when, status: String(last.status) })}
    </>
  ) : (
    <span className="text-status-danger">
      {t('Last delivery failed {when}: {error}', { when, error: last.error ?? '' })}
    </span>
  )
}

export function WebhookCard({
  hook,
  busy,
  onToggle,
  onTest,
  onRotateSecret,
  onReauthorize,
  onEdit,
  onDelete,
}: {
  hook: TeamWebhook
  busy: boolean
  onToggle: (enabled: boolean) => void
  onTest: () => void
  onRotateSecret: () => void
  onReauthorize: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const isTeamWide = hook.scope === 'team'

  return (
    <div className="rounded-xl border border-line-control p-4">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-medium text-main">{hook.name}</p>
          <p className="mt-0.5 truncate font-mono text-[12px] text-tertiary">{hook.url}</p>
        </div>
        <Switch
          checked={hook.enabled}
          disabled={busy}
          onChange={onToggle}
          label={
            hook.enabled
              ? t('Disable {title}', { title: hook.name })
              : t('Enable {title}', { title: hook.name })
          }
        />
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className="rounded-md bg-surface-sunken px-1.5 py-0.5 text-[11.5px] text-secondary">
          {isTeamWide ? t('Scope: Team-wide') : t('Scope: Session-bound')}
        </span>
        <span className="rounded-md bg-surface-sunken px-1.5 py-0.5 text-[11.5px] text-secondary">
          {hook.hasSigningSecret ? t('HMAC signing enabled') : t('HMAC signing unavailable')}
        </span>
        {hook.events.map((event) => (
          <span
            key={event}
            className="rounded-md bg-surface-sunken px-1.5 py-0.5 font-mono text-[11.5px] text-secondary"
          >
            {event}
          </span>
        ))}
      </div>
      {hook.authorizationValid === false && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-status-danger/40 bg-status-danger/5 px-3 py-2 text-[12px] text-status-danger">
          <span>
            {t(
              'Creator authorization expired. Re-authorize as a team administrator to resume deliveries.',
            )}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={onReauthorize}
          >
            <UiIcon size={14} icon={ShieldCheckIcon} className="mr-1.5 h-3.5 w-3.5" />
            {t('Re-authorize')}
          </Button>
        </div>
      )}
      <div className="mt-2 space-y-0.5 text-[12px] text-tertiary">
        {hook.headers.length > 0 && (
          <p>{t('Headers: {names}', { names: hook.headers.join(', ') })}</p>
        )}
        {hook.disabledReason && (
          <p className="text-status-danger">
            {t('Switched off: {reason}', { reason: hook.disabledReason })}
          </p>
        )}
        <p>
          <LastDelivery hook={hook} />
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-1">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onRotateSecret}>
          <UiIcon size={16} icon={KeyRoundIcon} className="mr-1.5 h-4 w-4" />
          {t('Rotate secret')}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onTest}>
          <UiIcon size={16} icon={SendIcon} className="mr-1.5 h-4 w-4" />
          {t('Send test')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
          <UiIcon size={16} icon={PencilIcon} className="mr-1.5 h-4 w-4" />
          {t('Edit')}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onDelete}>
          <UiIcon size={16} icon={Trash2Icon} className="mr-1.5 h-4 w-4" />
          {t('Delete')}
        </Button>
      </div>
    </div>
  )
}
