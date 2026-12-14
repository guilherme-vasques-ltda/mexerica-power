// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { providerNames } from './model'

import type { Grant, PluginOp, Provider, Target } from './contract'

export type OwnedBot = { sessionId: string; title: string }
const projectHints: Record<Provider, string> = {
  capy: t('Project ID or code'),
  devin: t('Repository (owner/repo)'),
  cursor: t('GitHub repository URL'),
  paradev: t('Project or cloud environment ID'),
  t3: t('Project ID'),
}

export function BotGrants({
  bots,
  grants,
  onChange,
  disabled,
  overview,
}: {
  bots: OwnedBot[]
  grants: Record<string, Grant>
  onChange: (grants: Record<string, Grant>) => void
  disabled: boolean
  /** Only where the server and the service support reading the whole project. */
  overview?: { bots: string[]; onChange: (bots: string[]) => void }
}) {
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="mb-2 font-medium">{t('Bot access to this project')}</legend>
      {bots.length === 0 && (
        <p className="text-sm text-secondary">{t('You have no Bots in this team yet.')}</p>
      )}
      {bots.map((bot) => (
        <div key={bot.sessionId} className="space-y-2">
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>{bot.title}</span>
            <AppSelect
              ariaLabel={t('Access for {bot}', { bot: bot.title })}
              value={grants[bot.sessionId] ?? 'none'}
              disabled={disabled}
              onValueChange={(value) => {
                const next = { ...grants }

                if (value === 'status' || value === 'approve') next[bot.sessionId] = value
                else delete next[bot.sessionId]
                onChange(next)
              }}
              className="min-w-0"
              options={[
                { value: 'none', label: t('No access') },
                { value: 'status', label: t('Status only') },
                { value: 'approve', label: t('Send after my confirmation') },
              ]}
            />
          </label>
          {overview && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={overview.bots.includes(bot.sessionId)}
                disabled={disabled}
                onChange={(event) =>
                  overview.onChange(
                    event.target.checked
                      ? [...overview.bots, bot.sessionId]
                      : overview.bots.filter((id) => id !== bot.sessionId),
                  )
                }
              />
              {t('View project progress in the service')}
            </label>
          )}
        </div>
      ))}
      {overview && (
        <p className="text-sm text-secondary">
          {t(
            'The Bot can read titles, states and the latest reply of every conversation in this project in the service, including ones you did not send through it. It works only while nobody else is in the Bot’s chats, and it sends nothing without your confirmation.',
          )}
        </p>
      )}
    </fieldset>
  )
}

export function ConnectForm({
  providers,
  bots,
  busy,
  onConnect,
  onCancel,
}: {
  providers: Provider[]
  bots: OwnedBot[]
  busy: boolean
  onConnect: (op: PluginOp) => Promise<unknown>
  onCancel: () => void
}) {
  const [provider, setProvider] = useState<Provider>(providers[0] ?? 'capy')
  const [name, setName] = useState('')
  const [project, setProject] = useState('')
  const [token, setToken] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [grants, setGrants] = useState<Record<string, Grant>>({})
  const field = (key: string, label: string, placeholder = '', required = false, type = 'text') => (
    <label>
      {label}
      <input
        type={type}
        required={required}
        value={fields[key] ?? ''}
        placeholder={placeholder}
        onChange={(event) => setFields((values) => ({ ...values, [key]: event.target.value }))}
      />
    </label>
  )

  return (
    <form
      className="plugin-form"
      onSubmit={(event) => {
        event.preventDefault()
        const target: Target = { provider, project: project.trim() }

        for (const key of [
          'captain',
          'organization',
          'branch',
          'host',
          'agent',
          'endpoint',
        ] as const)
          if (fields[key]?.trim()) target[key] = fields[key].trim()
        if (fields.acuLimit) target.acuLimit = Number(fields.acuLimit)
        void onConnect({ kind: 'connect', name: name.trim(), target, token, grants })
          .then(() => {
            setToken('')
            onCancel()
          })
          .catch(() => {})
      }}
    >
      <h2 className="text-lg font-semibold">{t('Add development service')}</h2>
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        <label>
          {t('Service')}
          <AppSelect
            value={provider}
            disabled={busy}
            ariaLabel={t('Service')}
            onValueChange={(value) => {
              setProvider(value as Provider)
              setFields({})
              setToken('')
              setProject('')
            }}
            options={providers.map((id) => ({ value: id, label: providerNames[id] }))}
          />
        </label>
        <label>
          {t('Project alias')}
          <input
            required
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Checkout"
          />
        </label>
        <label>
          {projectHints[provider]}
          <input
            required
            maxLength={512}
            value={project}
            onChange={(event) => setProject(event.target.value)}
          />
        </label>
        {provider === 'capy' && field('captain', t('Captain ID (optional)'))}
        {provider === 'devin' && (
          <>
            {field('organization', t('Organization ID'), 'org-…', true)}
            {field('acuLimit', t('ACU limit (optional)'), '5', false, 'number')}
          </>
        )}
        {['cursor', 't3', 'paradev'].includes(provider) &&
          field('branch', t('Source branch (optional)'), 'main')}
        {provider === 'paradev' && (
          <>
            {field('host', t('Host ID or cloud'), 'cloud', true)}
            {field(
              'agent',
              t('Execution provider'),
              fields.host === 'cloud' ? 'claude / codex' : '',
              true,
            )}
          </>
        )}
        {provider === 't3' ? (
          field('endpoint', t('T3 MCP endpoint'), 'https://…t3coderelay.com/mcp', true, 'url')
        ) : (
          <label>
            {t('API token')}
            <input
              type="password"
              autoComplete="off"
              required
              value={token}
              onChange={(event) => setToken(event.target.value)}
            />
          </label>
        )}
      </fieldset>
      <p className="text-sm text-secondary">
        {t(
          'Use the same alias for destinations that work on the same project. Verify that they can access the intended repository and revision.',
        )}
      </p>
      <BotGrants bots={bots} grants={grants} onChange={setGrants} disabled={busy} />
      <p className="plugin-notice">
        {provider === 't3'
          ? t(
              'Continue in your browser to authorize T3 Code. Credentials stay on the server and are never given to the Bot.',
            )
          : t(
              'The credential is stored securely on the server and is never given to the Bot. Connecting does not start work.',
            )}
      </p>
      <footer className="flex justify-end gap-3">
        <button type="button" className="plugin-button" disabled={busy} onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button
          type="submit"
          className="plugin-button primary"
          disabled={busy || !providers.includes(provider)}
        >
          {busy
            ? t('Connecting…')
            : provider === 't3'
              ? t('Authorize T3 Code')
              : t('Verify and connect')}
        </button>
      </footer>
    </form>
  )
}
