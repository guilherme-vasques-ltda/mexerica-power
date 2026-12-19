import { useMutation } from '@tanstack/react-query'
import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'

import { LINEAR_KEYS_URL, linearError, linearKeyValid } from '../../../shared/mexerica/linear'
import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { Button } from '../../components/ui/button'
import { fieldClass, InputGroup, InputGroupInput } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { connectPersonalCredential } from '../../views/settings/personalCredentials'

import { linearFailed, refreshLinear, useConnectLinearKey } from './use-linear'

import type { LinearAccountView, LinearCapabilities } from '../../../shared/mexerica/linear'
import type { ReactNode } from 'react'

function Step({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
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
  primary,
  onStarted,
}: {
  teamId: string
  primary: boolean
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
            {t('The simplest way. Opens the browser so you can sign in to your Linear account.')}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={primary ? 'primary' : 'secondary'}
          disabled={start.isPending}
          onClick={() => start.mutate()}
        >
          {t('Sign in')}
        </Button>
      </div>
    </section>
  )
}

function WorkspaceDoor({
  teamId,
  isAdmin,
  onStarted,
}: {
  teamId: string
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
        if (!cancelled.current) linearFailed(t('Could not connect Linear'), err)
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
      <Button type="button" size="sm" variant="secondary" onClick={() => start.mutate()}>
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
    </section>
  )
}

function PersonalKeyDoor({
  teamId,
  keyOnly,
  onTypingChange,
  onConnected,
}: {
  teamId: string
  keyOnly: boolean
  onTypingChange: (typing: boolean) => void
  onConnected: (account: LinearAccountView) => void
}) {
  const [key, setKey] = useState('')
  const [invalid, setInvalid] = useState(false)
  const connect = useConnectLinearKey(teamId)
  const trimmed = key.trim()
  const submit = () => {
    if (connect.isPending || !trimmed) return
    if (!linearKeyValid(trimmed)) {
      setInvalid(true)
      toast.error(t('Could not connect Linear'), t('The Linear key starts with lin_api_.'))

      return
    }
    connect.mutate(trimmed, {
      onSuccess: (account) => {
        setKey('')
        setInvalid(false)
        onTypingChange(false)
        onConnected(account)
      },
      onError: (err) => {
        if (linearError(parseAtlasError(err).code) === 'key_invalid') setInvalid(true)
      },
    })
  }

  return (
    <section className="space-y-3">
      <div className="min-w-0 space-y-0.5">
        {!keyOnly && <h4 className="text-[13px] font-medium text-main">{t('Personal key')}</h4>}
        <p className="text-[12.5px] text-secondary">
          {t('The key is kept on the server. The Bot never sees it.')}
        </p>
      </div>
      <ol className="space-y-3">
        <Step n={1} title={t('Open the Linear keys page.')}>
          <div className="space-y-1">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => void api.appOpenExternal(LINEAR_KEYS_URL)}
            >
              <ExternalLink aria-hidden size={14} />
              {t('Open Linear')}
            </Button>
            <p className="text-[12px] text-tertiary">
              {t('It is under Settings › Security & access.')}
            </p>
          </div>
        </Step>
        <Step
          n={2}
          title={t('Click New API key, give it a name (for example Mexerica) and copy the key.')}
        />
        <Step n={3} title={t('Paste the key here.')}>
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
                aria-invalid={invalid ? true : undefined}
                className={`${fieldClass} h-8${invalid ? ' !border-warning focus:!border-warning' : ''}`}
                value={key}
                aria-label={t('Personal Linear key')}
                placeholder={t('lin_api_…')}
                onChange={(event) => {
                  setKey(event.target.value)
                  setInvalid(false)
                  onTypingChange(event.target.value.trim().length > 0)
                }}
              />
            </InputGroup>
            <Button
              type="submit"
              size="sm"
              variant="primary"
              disabled={connect.isPending || !trimmed}
            >
              {connect.isPending ? t('Connecting…') : t('Connect')}
            </Button>
          </form>
        </Step>
      </ol>
    </section>
  )
}

/** The ways to connect another Linear account that this server offers. */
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
  const [typingKey, setTypingKey] = useState(false)
  const showSignIn = capabilities.oauth
  const showWorkspace = capabilities.workspace
  const showKey = capabilities.keys
  const divider = <div aria-hidden className="border-t border-line-control/45" />

  return (
    <div className="space-y-4">
      {showSignIn && <SignInDoor teamId={teamId} primary={!typingKey} onStarted={onStarted} />}
      {showSignIn && (showWorkspace || showKey) && divider}
      {showWorkspace && <WorkspaceDoor teamId={teamId} isAdmin={isAdmin} onStarted={onStarted} />}
      {showWorkspace && showKey && divider}
      {showKey && (
        <PersonalKeyDoor
          teamId={teamId}
          keyOnly={!showSignIn && !showWorkspace}
          onTypingChange={setTypingKey}
          onConnected={onConnected}
        />
      )}
    </div>
  )
}
