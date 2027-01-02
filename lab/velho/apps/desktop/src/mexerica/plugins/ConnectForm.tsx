// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useRef, useState } from 'react'

import { AppSelect } from '../../components/ui/select'
import { useStableCallback } from '../../hooks/useStableCallback'
import { t } from '../../i18n'

import { BotGrants } from './BotGrants'
import { DiscardPrompt } from './DiscardPrompt'
import { providerNames } from './model'

import type { Grant, PluginOp, Provider, Target } from './contract'
import type { OwnedBot } from './BotGrants'

export { BotGrants }
export type { OwnedBot } from './BotGrants'

const projectHints: Record<Provider, string> = {
  capy: t('Project ID or code'),
  devin: t('Repository (owner/repo)'),
  cursor: t('GitHub repository URL'),
  paradev: t('Project or cloud environment ID'),
  t3: t('Project ID'),
  cloudroom: t('Workspace'),
}

export function ConnectForm({
  providers,
  bots,
  busy,
  onConnect,
  onCancel,
  cancelRequest = 0,
}: {
  providers: Provider[]
  bots: OwnedBot[]
  busy: boolean
  onConnect: (op: PluginOp) => Promise<unknown>
  onCancel: () => void
  /** Raised by the page's own Cancel button, which closes through the same check. */
  cancelRequest?: number
}) {
  const [provider, setProvider] = useState<Provider>(providers[0] ?? 'capy')
  const [name, setName] = useState('')
  const [project, setProject] = useState('')
  const [token, setToken] = useState('')
  const [fields, setFields] = useState<Record<string, string>>({})
  const [grants, setGrants] = useState<Record<string, Grant>>({})
  const [discarding, setDiscarding] = useState(false)
  const sending = useRef(false)
  const touched =
    Boolean(name || project || token || Object.keys(grants).length) ||
    Object.values(fields).some(Boolean)
  const cancel = useStableCallback(() => (touched ? setDiscarding(true) : onCancel()))
  const openedAt = useRef(cancelRequest)

  useEffect(() => {
    if (cancelRequest !== openedAt.current) cancel()
  }, [cancelRequest, cancel])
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
        if (sending.current) return
        sending.current = true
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
          .finally(() => {
            sending.current = false
          })
      }}
    >
      <h2 className="text-lg font-semibold">{t('Add development service')}</h2>
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-medium">{t('1. Choose the service')}</legend>
        <label>
          {t('Service')}
          <AppSelect
            autoFocus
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
      </fieldset>
      <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
        <legend className="mb-2 font-medium">{t('2. Find the project')}</legend>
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
        {provider === 'devin' && field('organization', t('Organization ID'), 'org-…', true)}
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
        {provider === 'cloudroom' &&
          field('endpoint', t('Cloudroom address'), 'https://…', true, 'url')}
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
        {provider !== 'paradev' && (
          <details className="sm:col-span-2">
            <summary>{t('Advanced')}</summary>
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              {provider === 'capy' && field('captain', t('Captain ID (optional)'))}
              {provider === 'devin' &&
                field('acuLimit', t('ACU limit (optional)'), '5', false, 'number')}
              {['cursor', 't3'].includes(provider) &&
                field('branch', t('Source branch (optional)'), 'main')}
              {provider === 'cloudroom' &&
                field('agent', t('Execution provider'), 'codex / claude-code')}
            </div>
          </details>
        )}
        {provider === 'paradev' && field('branch', t('Source branch (optional)'), 'main')}
      </fieldset>
      <p className="text-sm text-secondary">
        {t(
          'Use the same alias for destinations that work on the same project. Verify that they can access the intended repository and revision.',
        )}
      </p>
      {provider === 'cloudroom' && (
        <p className="text-sm text-secondary">
          {t(
            'Use a public https:// address that the server can reach. A Cloudroom that only listens on your computer, or inside a private network or VPN, is out of reach.',
          )}
        </p>
      )}
      <fieldset disabled={busy}>
        <legend className="mb-2 font-medium">{t('3. Review each Bot’s access')}</legend>
        <BotGrants bots={bots} grants={grants} onChange={setGrants} disabled={busy} />
      </fieldset>
      <p className="plugin-notice">
        {provider === 't3'
          ? t(
              'Continue in your browser to authorize T3 Code. Credentials stay on the server and are never given to the Bot.',
            )
          : t(
              'The credential is stored securely on the server and is never given to the Bot. Connecting does not start work.',
            )}
      </p>
      {discarding && <DiscardPrompt onKeep={() => setDiscarding(false)} onDiscard={onCancel} />}
      <footer className="flex justify-end gap-3">
        <button type="button" className="plugin-button" disabled={busy} onClick={cancel}>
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
