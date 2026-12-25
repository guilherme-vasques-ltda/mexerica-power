import { useEffect } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n/index.ts'
import { useResetOnKey } from '../useResetOnKey'

import { useCloudProviderState } from './use-cloud-state'
import { useTokenProviderState } from './use-token-state'

import type { Provider } from './constants'

export type BindState = ReturnType<typeof useBindAccountState>

export function useBindAccountState(initialProvider: Provider) {
  const cloud = useCloudProviderState(initialProvider)
  const token = useTokenProviderState()

  function reset() {
    cloud.resetCloudState()
    token.resetTokenState()
  }

  return { ...cloud, ...token, reset }
}

/** Loads the federation details a setup guide shows. Pass a null `provider` to stay idle. */
function useSetupDetails<T>(
  provider: Provider | null,
  teamId: string,
  name: string,
  fetchInfo: (teamId: string) => Promise<T>,
  setInfo: (info: T | null) => void,
) {
  useEffect(() => {
    if (!provider) return
    let cancelled = false

    void fetchInfo(teamId)
      .then((info) => {
        if (!cancelled) setInfo(info)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setInfo(null)
        // Say so instead of showing hard-coded defaults: a wrong issuer, audience or
        // subject would guide the user to a trust policy the backend doesn't match.
        toast.apiError(t('Could not load {name} setup details', { name }), e)
      })

    return () => {
      cancelled = true
    }
  }, [provider, teamId, name, fetchInfo, setInfo])
}

export function useBindDialogEffects(st: BindState, open: boolean, teamId: string) {
  const { provider, setAzureOidc, setAwsOidc, setGcpWif, setTencentOidc } = st
  const shown = (...names: Provider[]) => (open && names.includes(provider) ? provider : null)

  // Clear any prior team's details first: with the dialog open, a team change would
  // otherwise show another team's subject or principal while the new request runs.
  useResetOnKey(`${String(open)}|${provider}|${teamId}`, () => {
    if (!open) return
    if (provider === 'azure') setAzureOidc(null)
    if (provider === 'aws' || provider === 'tailscale') setAwsOidc(null)
    if (provider === 'gcp') setGcpWif(null)
    if (provider === 'tencent') setTencentOidc(null)
    if (provider === 'aliyun') st.setAliyunOidc(null)
    if (provider === 'volcengine') st.setVolcengineOidc(null)
    if (provider === 'huawei') st.setHuaweiOidc(null)
  })

  useSetupDetails(
    shown('volcengine'),
    teamId,
    'Volcengine',
    api.atlasGetVolcengineOidcInfo,
    st.setVolcengineOidc,
  )
  useSetupDetails(
    shown('huawei'),
    teamId,
    'Huawei Cloud',
    api.atlasGetHuaweiOidcInfo,
    st.setHuaweiOidc,
  )
  useSetupDetails(shown('azure'), teamId, 'Azure', api.atlasGetAzureOidcInfo, setAzureOidc)
  useSetupDetails(shown('aws', 'tailscale'), teamId, 'AWS', api.atlasGetAwsOidcInfo, setAwsOidc)
  useSetupDetails(shown('gcp'), teamId, 'GCP', api.atlasGetGcpWifInfo, setGcpWif)
  useSetupDetails(
    shown('aliyun'),
    teamId,
    'Alibaba Cloud',
    api.atlasGetAliyunOidcInfo,
    st.setAliyunOidc,
  )
  useSetupDetails(
    shown('tencent'),
    teamId,
    'Tencent Cloud',
    api.atlasGetTencentOidcInfo,
    setTencentOidc,
  )
}
