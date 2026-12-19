import { useMutation } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'

import { LINEAR_KEYS_URL, linearKeyValid } from '../../../shared/mexerica/linear'
import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { connectPersonalCredential } from '../../views/settings/personalCredentials'

import { linearErrorText } from './copy'
import { linearFailed, refreshLinear, useConnectLinearKey } from './use-linear'

import type { LinearAccountView, LinearCapabilities } from '../../../shared/mexerica/linear'
import type { ReactNode } from 'react'

function Step({ n, title, children }: { n: number; title: string; children?: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex h-6 w-6 flex-none items-center justify-center rounded-full bg-surface-sunken text-[12px] font-semibold text-main"
      >
        {n}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-[13px] font-medium text-main">{title}</p>
        {children}
      </div>
    </li>
  )
}

function SignInDoor({
  teamId,
  enabled,
  onStarted,
}: {
  teamId: string
  enabled: boolean
  onStarted: () => void
}) {
  const start = useMutation(
    {
      mutationFn: () => connectPersonalCredential('linear', teamId),
      onSuccess: (opened) => {
        if (opened) onStarted()
      },
    },
    queryClient,
  )

  return (
    <section className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 space-y-0.5">
          <h4 className="text-[13px] font-medium text-main">{t('Sign in with Linear')}</h4>
          <p className="text-[12.5px] text-secondary">
            {t('Use your Linear account. Opens the browser.')}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={!enabled || start.isPending}
          onClick={() => start.mutate()}
        >
          {t('Sign in')}
        </Button>
      </div>
      {!enabled && (
        <p className="text-[12px] text-tertiary">
          {t('Not available on this server yet. Use a personal key.')}
        </p>
      )}
    </section>
  )
}

function WorkspaceDoor({
  teamId,
  enabled,
  isAdmin,
  onStarted,
}: {
  teamId: string
  enabled: boolean
  isAdmin: boolean
  onStarted: () => void
}) {
  const cancelled = useRef(false)
  const start = useMutation(
    {
      mutationFn: () => api.atlasStartLinearOAuth(teamId),
      onSuccess: () => {
        onStarted()
        refreshLinear(teamId)
      },
      onError: (err) => {
        if (!cancelled.current) linearFailed(t('Could not connect {name}', { name: 'Linear' }), err)
      },
      onSettled: () => {
        cancelled.current = false
      },
    },
    queryClient,
  )

  let action: ReactNode

  if (!isAdmin) {
    action = <p className="text-[12px] text-tertiary">{t('Ask the team administrator.')}</p>
  } else if (start.isPending) {
    action = (
      <span className="flex flex-wrap items-center gap-2">
        <span role="status" className="text-[12px] text-secondary">
          {t('Waiting for browser authorization…')}
        </span>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            cancelled.current = true
            void api.atlasCancelLinearOAuth(teamId)
          }}
        >
          {t('Cancel')}
        </Button>
      </span>
    )
  } else {
    action = (
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={!enabled}
        onClick={() => start.mutate()}
      >
        {t('Connect workspace')}
      </Button>
    )
  }

  return (
    <section className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 space-y-0.5">
          <h4 className="text-[13px] font-medium text-main">{t('Team workspace')}</h4>
          <p className="text-[12.5px] text-secondary">
            {t('An administrator connects a workspace for the whole team.')}
          </p>
        </div>
        {action}
      </div>
      {isAdmin && !enabled && (
        <p className="text-[12px] text-tertiary">{t('Not available on this server yet')}</p>
      )}
    </section>
  )
}

function PersonalKeyDoor({
  teamId,
  enabled,
  onConnected,
}: {
  teamId: string
  enabled: boolean
  onConnected: (account: LinearAccountView) => void
}) {
  const [key, setKey] = useState('')
  const connect = useConnectLinearKey(teamId)
  const trimmed = key.trim()
  const submit = () => {
    if (connect.isPending || !trimmed) return
    if (!linearKeyValid(trimmed)) {
      toast.error(
        t('Could not connect {name}', { name: 'Linear' }),
        t('The Linear key starts with lin_api_.'),
      )

      return
    }
    connect.mutate(trimmed, {
      onSuccess: (account) => {
        setKey('')
        onConnected(account)
      },
    })
  }

  return (
    <section className="space-y-3">
      <h4 className="text-[13px] font-medium text-main">{t('Personal key')}</h4>
      <ol className="space-y-3">
        <Step n={1} title={t('In Linear, open Settings › Security & access › Personal API keys.')}>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => void api.appOpenExternal(LINEAR_KEYS_URL)}
          >
            <ExternalLink aria-hidden size={14} />
            {t('Open Linear')}
          </Button>
        </Step>
        <Step n={2} title={t('Create a key.')} />
        <Step n={3} title={t('Paste it here.')}>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              submit()
            }}
          >
            <InputGroup className="min-w-56 flex-1">
              <InputGroupInput
                type="password"
                autoComplete="off"
                spellCheck={false}
                disabled={!enabled}
                className={`${fieldClass} h-8`}
                value={key}
                aria-label={t('Personal Linear key')}
                placeholder={t('lin_api_…')}
                onChange={(event) => setKey(event.target.value)}
              />
            </InputGroup>
            <Button type="submit" size="sm" disabled={!enabled || connect.isPending || !trimmed}>
              {connect.isPending ? t('Connecting…') : t('Connect')}
            </Button>
          </form>
        </Step>
      </ol>
      {!enabled && <p className="text-[12px] text-tertiary">{linearErrorText('unavailable')}</p>}
    </section>
  )
}

/** The three ways to connect another Linear account, opened in the page body. */
export function LinearConnect({
  teamId,
  capabilities,
  isAdmin,
  onConnected,
  onStarted,
}: {
  teamId: string
  capabilities: LinearCapabilities
  isAdmin: boolean
  onConnected: (account: LinearAccountView) => void
  onStarted: () => void
}) {
  return (
    <div className="space-y-4">
      <SignInDoor teamId={teamId} enabled={capabilities.oauth} onStarted={onStarted} />
      <div aria-hidden className="border-t border-line-control/45" />
      <WorkspaceDoor
        teamId={teamId}
        enabled={capabilities.workspace}
        isAdmin={isAdmin}
        onStarted={onStarted}
      />
      <div aria-hidden className="border-t border-line-control/45" />
      <PersonalKeyDoor teamId={teamId} enabled={capabilities.keys} onConnected={onConnected} />
    </div>
  )
}
