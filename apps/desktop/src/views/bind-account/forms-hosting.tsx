import { t } from '../../i18n'

import { Field, TextInput } from './shared'

import type { BindState } from './use-bind-state'

export function LinodeForm({ st }: { st: BindState }) {
  const { linodeLabel, setLinodeLabel, linodeToken, setLinodeToken } = st

  return (
    <>
      <Field label={t('Label')} hint={t('A friendly name to identify this Linode account.')}>
        <TextInput
          value={linodeLabel}
          onChange={setLinodeLabel}
          placeholder={t('My Linode Account')}
        />
      </Field>
      <Field
        label={t('Personal Access Token')}
        hint={t(
          'Create a token at Linode Cloud Manager → Profile → API Tokens with Read/Write access.',
        )}
      >
        <TextInput
          type="password"
          value={linodeToken}
          onChange={setLinodeToken}
          placeholder={t('Linode personal access token')}
        />
      </Field>
    </>
  )
}

export function HetznerForm({ st }: { st: BindState }) {
  const { hetznerLabel, setHetznerLabel, hetznerToken, setHetznerToken } = st

  return (
    <>
      <Field label={t('Label')} hint={t('A friendly name to identify this Hetzner project.')}>
        <TextInput
          value={hetznerLabel}
          onChange={setHetznerLabel}
          placeholder={t('My Hetzner Project')}
        />
      </Field>
      <Field
        label={t('API Token')}
        hint={t(
          'Create a token in Hetzner Cloud Console → your project → Security → API Tokens with Read & Write access.',
        )}
      >
        <TextInput
          type="password"
          value={hetznerToken}
          onChange={setHetznerToken}
          placeholder={t('Hetzner Cloud API token')}
        />
      </Field>
    </>
  )
}

export function BetterStackForm({ st }: { st: BindState }) {
  const {
    betterStackLabel,
    setBetterStackLabel,
    betterStackUptimeApiToken,
    setBetterStackUptimeApiToken,
    betterStackTelemetryApiToken,
    setBetterStackTelemetryApiToken,
  } = st

  return (
    <>
      <Field label={t('Label')} hint={t('A friendly name for this Better Stack team or account.')}>
        <TextInput
          value={betterStackLabel}
          onChange={setBetterStackLabel}
          placeholder={t('Production Better Stack')}
        />
      </Field>
      <Field
        label={t('Uptime API Token')}
        hint={t('Optional. Enables Uptime monitors and monitor configuration management.')}
      >
        <TextInput
          type="password"
          value={betterStackUptimeApiToken}
          onChange={setBetterStackUptimeApiToken}
          placeholder={t('Better Stack Uptime API token')}
        />
      </Field>
      <Field
        label={t('Telemetry API Token')}
        hint={t('Optional. Enables Telemetry sources, collectors, and metrics.')}
      >
        <TextInput
          type="password"
          value={betterStackTelemetryApiToken}
          onChange={setBetterStackTelemetryApiToken}
          placeholder={t('Better Stack Telemetry API token')}
        />
      </Field>
    </>
  )
}

export function UptimeKumaForm({ st }: { st: BindState }) {
  const {
    uptimeKumaLabel,
    setUptimeKumaLabel,
    uptimeKumaBaseUrl,
    setUptimeKumaBaseUrl,
    uptimeKumaAuthToken,
    setUptimeKumaAuthToken,
    uptimeKumaUsername,
    setUptimeKumaUsername,
    uptimeKumaPassword,
    setUptimeKumaPassword,
  } = st

  return (
    <>
      <Field label={t('Label')} hint={t('A friendly name for this Uptime Kuma instance.')}>
        <TextInput
          value={uptimeKumaLabel}
          onChange={setUptimeKumaLabel}
          placeholder={t('Production Uptime Kuma')}
        />
      </Field>
      <Field label={t('Base URL')} hint={t('The public URL of your Uptime Kuma dashboard.')}>
        <TextInput
          type="url"
          value={uptimeKumaBaseUrl}
          onChange={setUptimeKumaBaseUrl}
          placeholder="https://status.example.com"
        />
      </Field>
      <Field
        label={t('Auth Token')}
        hint={t(
          'Use this when the instance has 2FA enabled. Leave empty to use username/password.',
        )}
      >
        <TextInput
          type="password"
          value={uptimeKumaAuthToken}
          onChange={setUptimeKumaAuthToken}
          placeholder={t('Uptime Kuma auth token')}
        />
      </Field>
      <Field label={t('Username')}>
        <TextInput
          value={uptimeKumaUsername}
          onChange={setUptimeKumaUsername}
          placeholder="admin"
        />
      </Field>
      <Field label={t('Password')}>
        <TextInput
          type="password"
          value={uptimeKumaPassword}
          onChange={setUptimeKumaPassword}
          placeholder={t('Uptime Kuma password')}
        />
      </Field>
    </>
  )
}
