// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { canConfigureDirectGoogle } from '../../mexerica/google-direct-oauth'
import {
  googleConnectionStatus,
  useGoogleConnectionStatus,
} from '../../mexerica/use-google-connection-status'

import { CopyableValue } from '../bind-account/shared'
import { inputClasses } from './styles'
import { useAdminName } from './useAdminName'

import type { AtlasTeam, TeamGoogleClient } from '../../types'

// The team's own Google OAuth client, which members' Gmail and Google Drive
// Personal Credentials connect through. The secret is write-only. Where the
// deployment offers Composio, members can connect without one,
// so the client is optional until the team saves it.
export function GoogleOAuthClientCard({ team }: { team: AtlasTeam }) {
  const status = useGoogleConnectionStatus(team.id)

  if (!status || !canConfigureDirectGoogle(status)) return null

  return (
    <GoogleOAuthClientForm
      key={`${team.id}:${status.clientId ?? ''}`}
      team={team}
      status={status}
    />
  )
}

function GoogleOAuthClientForm({ team, status }: { team: AtlasTeam; status: TeamGoogleClient }) {
  const queryClient = useQueryClient()
  const { clientId: savedClientId, composio, redirectUris = [] } = status
  const isAdmin = team.role === 'ADMINISTRATOR'
  const [clientId, setClientId] = useState(savedClientId ?? '')
  const [clientSecret, setClientSecret] = useState('')
  const [saving, setSaving] = useState(false)
  const admin = useAdminName(team.id, !isAdmin)

  async function save() {
    setSaving(true)
    try {
      await api.atlasSetTeamGoogleClient(team.id, clientId.trim(), clientSecret)
      queryClient.setQueryData(googleConnectionStatus(team.id).queryKey, {
        ...status,
        clientId: clientId.trim(),
      })
      setClientSecret('')
      toast.success(t('Google OAuth client saved'))
    } catch (err) {
      toast.apiError(t('Could not save the Google OAuth client'), err, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    try {
      await api.atlasDeleteTeamGoogleClient(team.id)
      queryClient.setQueryData(googleConnectionStatus(team.id).queryKey, {
        ...status,
        clientId: null,
      })
      toast.success(t('Google OAuth client removed'))
    } catch (err) {
      toast.apiError(t('Could not remove the Google OAuth client'), err)
    } finally {
      setSaving(false)
    }
  }

  const optional = composio && savedClientId === null
  let memberStatus = t('Not configured. Ask a team administrator to add one.')

  if (savedClientId) {
    memberStatus = t('Configured. Connect Gmail, Google Drive or Google Calendar in Connectors.')
  } else if (composio) {
    memberStatus = t('Not required. Connect Gmail, Google Drive or Google Calendar in Connectors.')
  } else if (admin) {
    memberStatus = t('Not configured. Ask {name} to add one.', { name: admin })
  }

  return (
    <div className="mt-10">
      <div className="mb-4">
        <h2 className="text-[15px] font-semibold text-main">
          {t('Google OAuth client')}
          {optional && isAdmin && (
            <span className="ml-2 text-[12px] font-normal text-tertiary">{t('Optional')}</span>
          )}
        </h2>
        <p className="mt-1 text-[13px] text-tertiary">
          {optional
            ? t(
                'Members can connect Gmail, Google Drive and Google Calendar in Connectors through Composio. Add your own Google Cloud OAuth client to connect through it instead.',
              )
            : t(
                'Members connect Gmail, Google Drive and Google Calendar through your own Google Cloud OAuth client.',
              )}
        </p>
      </div>

      {isAdmin ? (
        <form
          className="space-y-3 rounded-lg border border-line-control/70 bg-surface px-4 py-3.5"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <input
            type="text"
            required
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder={t('Client ID (…apps.googleusercontent.com)')}
            aria-label={t('Client ID')}
            className={inputClasses}
          />
          <input
            type="password"
            required
            value={clientSecret}
            onChange={(e) => setClientSecret(e.target.value)}
            placeholder={
              savedClientId
                ? t('Client secret (saved, enter a new one to replace)')
                : t('Client secret')
            }
            aria-label={t('Client secret')}
            autoComplete="off"
            className={inputClasses}
          />
          {redirectUris.length > 0 && (
            <div className="space-y-1.5 border-t border-line-control/50 pt-3">
              <p className="text-xs text-secondary">{t('OAuth redirect URL')}</p>
              {redirectUris.map((uri) => (
                <CopyableValue key={uri} value={uri} />
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            {savedClientId && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={saving}
                onClick={() => void remove()}
              >
                {t('Remove')}
              </Button>
            )}
            <Button size="sm" type="submit" disabled={saving || !clientId.trim() || !clientSecret}>
              {saving ? t('Saving…') : t('Save')}
            </Button>
          </div>
        </form>
      ) : (
        <div className="rounded-lg border border-line-control/70 bg-surface px-4 py-3.5 text-[12.5px] text-secondary">
          {memberStatus}
        </div>
      )}
    </div>
  )
}
