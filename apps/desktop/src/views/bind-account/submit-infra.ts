import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'

import { runBind } from './submit-env'

import type { SubmitEnv } from './submit-env'
import type { BindState } from './use-bind-state'

export async function submitLinode(st: BindState, env: SubmitEnv) {
  const { setError } = st
  const label = st.linodeLabel.trim()
  const token = st.linodeToken.trim()

  if (!label) {
    setError(t('Label is required.'))

    return
  }
  if (!token) {
    setError(t('Linode API token is required.'))

    return
  }
  await runBind(st, env, () => api.atlasBindLinodeAccount(env.teamId, label, token, env.share))
}

export async function submitHetzner(st: BindState, env: SubmitEnv) {
  const label = st.hetznerLabel.trim()
  const token = st.hetznerToken.trim()

  if (!label) {
    toast.error(t('Label is required'))

    return
  }
  if (!token) {
    toast.error(t('Hetzner Cloud API token is required'))

    return
  }
  await runBind(
    st,
    env,
    () => api.atlasBindHetznerAccount(env.teamId, label, token, env.share),
    (e) =>
      toast.apiError(t('Could not connect {name}', { name: 'Hetzner Cloud' }), e, {
        fallback: t('Check the details and your connection, then try again.'),
      }),
  )
}

export async function submitBetterStack(st: BindState, env: SubmitEnv) {
  const { setError } = st
  const label = st.betterStackLabel.trim()
  const uptimeApiToken = st.betterStackUptimeApiToken.trim()
  const telemetryApiToken = st.betterStackTelemetryApiToken.trim()

  if (!label) {
    setError(t('Label is required.'))

    return
  }
  if (!uptimeApiToken && !telemetryApiToken) {
    setError(t('Provide at least one Better Stack API token.'))

    return
  }
  await runBind(st, env, () =>
    api.atlasBindBetterStackIntegration(
      env.teamId,
      label,
      uptimeApiToken || null,
      telemetryApiToken || null,
      env.share,
    ),
  )
}

export async function submitUptimeKuma(st: BindState, env: SubmitEnv) {
  const label = st.uptimeKumaLabel.trim()
  const baseUrl = st.uptimeKumaBaseUrl.trim()
  const username = st.uptimeKumaUsername.trim()
  const password = st.uptimeKumaPassword
  const authToken = st.uptimeKumaAuthToken.trim()

  if (!label) {
    toast.error(t('Label is required.'))

    return
  }
  if (!/^https?:\/\//i.test(baseUrl)) {
    toast.error(t('Base URL must start with http:// or https://.'))

    return
  }
  if (!authToken && (!username || !password)) {
    toast.error(t('Provide either an auth token or username/password.'))

    return
  }
  await runBind(
    st,
    env,
    () =>
      api.atlasBindUptimeKumaInstance(
        env.teamId,
        {
          label,
          baseUrl,
          ...(authToken ? { authToken } : { username, password }),
        },
        env.share,
      ),
    (e) =>
      toast.apiError(t('Could not connect {name}', { name: 'Uptime Kuma' }), e, {
        fallback: t('Check the details and your connection, then try again.'),
      }),
  )
}

export async function submitTailscale(st: BindState, env: SubmitEnv) {
  const { tailscaleFederated } = st
  const label = st.tailscaleLabel.trim()
  const clientId = st.tailscaleClientId.trim()
  const clientSecret = st.tailscaleClientSecret.trim()

  if (!label) {
    toast.error(t('Label is required.'))

    return
  }
  if (!clientId) {
    toast.error(t('Tailscale client ID is required.'))

    return
  }
  if (!tailscaleFederated && !clientSecret) {
    toast.error(t('Tailscale OAuth client secret is required.'))

    return
  }
  await runBind(
    st,
    env,
    () =>
      api.atlasBindTailscaleClient(
        env.teamId,
        label,
        clientId,
        tailscaleFederated ? null : clientSecret,
        tailscaleFederated,
        env.share,
      ),
    (e) =>
      toast.apiError(t('Failed to bind Tailscale client'), e, {
        fallback: t('Check the details and your connection, then try again.'),
      }),
  )
}
