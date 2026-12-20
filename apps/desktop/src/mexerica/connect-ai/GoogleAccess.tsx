import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { googleAccessApi, googleAccessView, shownDate } from './googleAccessContract'
import { GoogleAccessForm } from './GoogleAccessForm'

import type { LocalEngine } from '../engine/contract'
import type { GoogleAccessState } from './googleAccessContract'
import type { ReactNode } from 'react'

const BILLING: Record<GoogleAccessState['billing'], string> = {
  unknown: t('Billing on the project: not confirmed.'),
  'declared-active': t('Billing on the project: you declared it active.'),
  'verified-active': t('Billing on the project: confirmed active.'),
  'verified-inactive': t('Billing on the project is off.'),
}

function askText(state: GoogleAccessState): string {
  if (state.status === 'outdated')
    return t(
      'The declaration text changed. Declare again to use new operations with private content.',
    )
  if (state.status === 'revoked')
    return t('You revoked the declaration on {date}. This connection keeps working as before.', {
      date: shownDate(state.revokedAt),
    })

  return t(
    'Without this declaration, this connection keeps working as it does today. New operations that send private content to Google need it.',
  )
}

/** A Google connection's professional-use declaration: dated, versioned and revocable (MEP-1466). */
export function GoogleAccess({
  teamId,
  connectionId,
  disabled,
}: {
  teamId: string
  connectionId: string
  disabled: boolean
}) {
  const queryKey = ['google-access', teamId, connectionId]
  const access = useQuery(
    {
      queryKey,
      queryFn: () => googleAccessApi().googleAccessRead(teamId, connectionId),
      retry: false,
    },
    queryClient,
  )
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const state = access.data
  const view = access.isError ? 'hidden' : googleAccessView(state)

  if (view === 'hidden' || !state) return null

  const save = async (change: () => Promise<GoogleAccessState>, failure: string) => {
    setBusy(true)
    try {
      queryClient.setQueryData(queryKey, await change())
      setOpen(false)
    } catch (error) {
      toast.apiError(failure, error)
      void access.refetch()
    } finally {
      setBusy(false)
    }
  }
  const off = disabled || busy

  let body: ReactNode

  if (view === 'declared')
    body = (
      <div className="space-y-1.5">
        <p className="text-xs text-success">
          {t('Professional use declared on {date}.', { date: shownDate(state.declaredAt) })}
        </p>
        <p className="text-xs text-secondary">{BILLING[state.billing]}</p>
        {!state.privateAllowed && (
          <p className="text-xs text-tertiary">
            {t('New operations with private content stay off for now.')}
          </p>
        )}
        <Button
          size="sm"
          variant="ghost"
          type="button"
          disabled={off}
          onClick={() =>
            void save(
              () =>
                googleAccessApi().googleAccessRevoke(teamId, connectionId, {
                  revision: state.revision,
                }),
              t('Could not revoke the declaration'),
            )
          }
        >
          {t('Revoke declaration')}
        </Button>
      </div>
    )
  else if (open)
    body = (
      <GoogleAccessForm
        state={state}
        disabled={off}
        onCancel={() => setOpen(false)}
        onDeclare={(answers) =>
          void save(
            () =>
              googleAccessApi().googleAccessDeclare(teamId, connectionId, {
                revision: state.revision,
                termsVersion: state.termsVersion,
                professional: true,
                adult: true,
                regionEligible: true,
                ...answers,
              }),
            t('Could not save the declaration'),
          )
        }
      />
    )
  else
    body = (
      <div role="note" className="space-y-2 rounded-lg bg-state-hover px-3 py-2">
        <p className="text-xs text-secondary">{askText(state)}</p>
        <Button
          size="sm"
          variant="secondary"
          type="button"
          disabled={off}
          onClick={() => setOpen(true)}
        >
          {t('Declare professional use')}
        </Button>
      </div>
    )

  return (
    <section className="space-y-2" aria-label={t('Professional use with Google')}>
      <h3 className="text-sm font-semibold text-main">{t('Professional use with Google')}</h3>
      {body}
    </section>
  )
}

/** The block on a connection's page: only a saved direct Google key connection gets it. */
export function GoogleAccessFor({
  profile,
  teamId,
  disabled,
}: {
  profile: LocalEngine['profiles'][number]
  teamId?: string
  disabled: boolean
}) {
  if (profile.kind !== 'card' || profile.card !== 'google' || !teamId) return null

  return <GoogleAccess teamId={teamId} connectionId={profile.instanceId} disabled={disabled} />
}
