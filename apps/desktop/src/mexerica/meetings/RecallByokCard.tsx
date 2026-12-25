// Workspace BYOK Recall.ai account configuration card in Settings -> General (MEP-831).
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { inputClasses } from '../../views/settings/styles'

import { formatRecallKeyMask, RECALL_REGIONS, recallAccountQueryKey } from './recall-byok-types'

import type { RecallRegion, RecallSttProvider, TeamRecallAccount } from './recall-byok-types'
import type { AtlasTeam } from '../../types'

const REGION_LABELS: Record<RecallRegion, string> = {
  'us-west-2': 'US West (us-west-2)',
  'us-east-1': 'US East (us-east-1)',
  'eu-central-1': 'EU Central (eu-central-1)',
  'ap-northeast-1': 'Asia Pacific (ap-northeast-1)',
}

export function RecallByokCard({ team }: { team: AtlasTeam }) {
  const { data } = useQuery({
    queryKey: recallAccountQueryKey(team.id),
    queryFn: () => api.atlasGetTeamRecallAccount(team.id),
    retry: false,
  })

  if (!data) return null

  return (
    <RecallByokForm
      key={`${team.id}:${data.configured ? data.updatedAt : 'none'}`}
      team={team}
      account={data}
    />
  )
}

function RecallByokForm({ team, account }: { team: AtlasTeam; account: TeamRecallAccount }) {
  const queryClient = useQueryClient()
  const isAdmin = team.role === 'ADMINISTRATOR'
  const [region, setRegion] = useState<RecallRegion>(
    account.configured ? account.region : 'us-west-2',
  )
  const [sttProvider, setSttProvider] = useState<RecallSttProvider>(
    account.configured && account.sttProvider ? account.sttProvider : 'deepgram',
  )
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null)
  const [testOk, setTestOk] = useState(false)

  async function save() {
    const trimmed = apiKey.trim()

    if (!trimmed || busy) return
    setBusy('save')
    setTestOk(false)
    try {
      const saved = await api.atlasSetTeamRecallAccount(team.id, {
        apiKey: trimmed,
        region,
        sttProvider,
      })

      queryClient.setQueryData(recallAccountQueryKey(team.id), saved)
      setApiKey('')
      toast.success(t('Recall.ai account saved'))
    } catch (err) {
      toast.apiError(t('Could not save Recall.ai account'), err, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setBusy(null)
    }
  }

  async function testConnection() {
    if (busy) return
    setBusy('test')
    setTestOk(false)
    try {
      const trimmed = apiKey.trim()

      await api.atlasTestTeamRecallAccount(
        team.id,
        trimmed ? { apiKey: trimmed, region } : undefined,
      )
      setTestOk(true)
      void queryClient.invalidateQueries({ queryKey: recallAccountQueryKey(team.id) })
      toast.success(t('Recall.ai connection verified'))
    } catch (err) {
      void queryClient.invalidateQueries({ queryKey: recallAccountQueryKey(team.id) })
      toast.apiError(t('Recall.ai connection failed'), err)
    } finally {
      setBusy(null)
    }
  }

  async function remove() {
    if (busy) return
    setBusy('remove')
    setTestOk(false)
    try {
      await api.atlasDeleteTeamRecallAccount(team.id)
      queryClient.setQueryData(recallAccountQueryKey(team.id), { configured: false })
      setApiKey('')
      toast.success(t('Recall.ai account removed'))
    } catch (err) {
      toast.apiError(t('Could not remove Recall.ai account'), err)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mt-10">
      <div className="mb-4">
        <h2 className="text-[15px] font-semibold text-main">
          {t('Meeting bots (Recall.ai BYOK)')}
          <span className="ml-2 text-[12px] font-normal text-tertiary">{t('Optional')}</span>
        </h2>
        <p className="mt-1 text-[13px] text-tertiary">
          {t(
            'Connect your own Recall.ai account for this workspace. Meeting bots run directly on your account without spending workspace credits or requiring Recall dashboard webhooks.',
          )}
        </p>
      </div>

      {account.configured && account.keyRejectedAt && (
        <div
          role="alert"
          className="mb-3 flex items-start gap-2 rounded-lg border border-error/40 bg-error/10 px-3.5 py-2.5 text-[12.5px] text-error"
        >
          <AlertTriangle size={15} className="mt-0.5 flex-shrink-0" />
          <div>
            <div className="font-medium">{t('Recall.ai key was rejected')}</div>
            <p className="mt-0.5 opacity-90">
              {account.keyRejectedReason ??
                t('Update the API key or top up your Recall.ai account before joining meetings.')}
            </p>
          </div>
        </div>
      )}

      {isAdmin ? (
        <form
          className="space-y-3 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          {account.configured && (
            <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-secondary">
              <span className="font-medium text-main">{t('Connected')}</span>
              <span className="font-mono">{formatRecallKeyMask(account.last4)}</span>
              <span>·</span>
              <span>{REGION_LABELS[account.region]}</span>
              {testOk && (
                <span className="inline-flex items-center gap-1 text-primary">
                  <CheckCircle2 size={13} />
                  {t('Verified')}
                </span>
              )}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="block">
              <span className="mb-1 block text-[12px] font-medium text-secondary">
                {t('Recall.ai region')}
              </span>
              <AppSelect
                value={region}
                onValueChange={(value) => setRegion(value as RecallRegion)}
                options={RECALL_REGIONS.map((r) => ({ value: r, label: REGION_LABELS[r] }))}
                ariaLabel={t('Recall.ai region')}
                disabled={busy !== null}
              />
            </div>

            <div className="block">
              <span className="mb-1 block text-[12px] font-medium text-secondary">
                {t('Transcription provider')}
              </span>
              <AppSelect
                value={sttProvider}
                onValueChange={(value) => setSttProvider(value as RecallSttProvider)}
                options={[
                  { value: 'deepgram', label: t('Deepgram Nova-3 (multilingual)') },
                  { value: 'recallai', label: t('Recall.ai Streaming') },
                ]}
                ariaLabel={t('Transcription provider')}
                disabled={busy !== null}
              />
            </div>
          </div>

          <label className="block">
            <span className="mb-1 block text-[12px] font-medium text-secondary">
              {account.configured ? t('Replace Recall.ai API key') : t('Recall.ai API key')}
            </span>
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={
                account.configured
                  ? t('Saved ({mask}) — paste a new key to rotate', {
                      mask: formatRecallKeyMask(account.last4),
                    })
                  : t('Paste your Recall.ai API key')
              }
              className={inputClasses}
              disabled={busy !== null}
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button size="sm" type="submit" disabled={!apiKey.trim() || busy !== null}>
              {busy === 'save' ? t('Saving…') : t('Save')}
            </Button>
            {(account.configured || apiKey.trim()) && (
              <Button
                size="sm"
                type="button"
                variant="secondary"
                disabled={busy !== null}
                onClick={() => void testConnection()}
              >
                {busy === 'test' ? t('Testing…') : t('Test connection')}
              </Button>
            )}
            {account.configured && (
              <Button
                size="sm"
                type="button"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => void remove()}
              >
                {busy === 'remove' ? t('Removing…') : t('Remove')}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <p className="text-[12.5px] text-tertiary">
          {account.configured
            ? t('Configured on {region}. Only workspace administrators can change it.', {
                region: REGION_LABELS[account.region],
              })
            : t('Not configured. Only workspace administrators can add a Recall.ai account.')}
        </p>
      )}
    </div>
  )
}
