import { useEffect, useRef, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { signInAccount } from './runtimeLogin'
import { RuntimeLoginBody } from './RuntimeLoginBody'
import { useRuntimeLogin } from './useRuntimeLogin'

import type { SignInMethod } from './ApiKeyEntry'
import type { RuntimeLogin } from './useRuntimeLogin'
import type { RuntimeInstance } from '../../types/runtime'
import type { ComponentProps, ComponentType } from 'react'

/** A sign-in's footer actions, for this dialog and for a flow that signs in as a step. */
export function RuntimeLoginActions({
  state,
  onClose,
}: {
  state: RuntimeLogin
  onClose: () => void
}) {
  return (
    <div className="flex gap-2 px-5 py-3">
      {state.back && (
        <Button size="sm" variant="secondary" onClick={state.back}>
          {t('Back')}
        </Button>
      )}
      <span className="flex-1" />
      <Button size="sm" variant="secondary" disabled={state.closing} onClick={onClose}>
        {state.failed || !state.login ? t('Close') : t('Cancel sign-in')}
      </Button>
      {state.confirm && (
        <Button size="sm" type="button" onClick={() => void state.confirm?.()}>
          {t('Confirm it’s you')}
        </Button>
      )}
      {state.failed && (
        <Button size="sm" type="button" onClick={state.restart}>
          {t('Try again')}
        </Button>
      )}
    </div>
  )
}

export function RuntimeLoginDialog({
  teamId,
  instance,
  apiKey,
  signedIn,
  onClose,
  frame: Frame = Modal,
}: {
  teamId: string
  instance: RuntimeInstance
  /** It is signed in with an API key now, which can be removed from here. */
  apiKey?: boolean
  /** It is signed in now, with its account unless `apiKey`. */
  signedIn?: boolean
  /** `connected` is true when the sign-in succeeded. */
  onClose: (connected: boolean) => void
  /** Shows it in place of the dialog, as on a page of its own. */
  frame?: ComponentType<ComponentProps<typeof Modal>>
}) {
  const account = signInAccount(instance.provider)
  const [current, setCurrent] = useState<SignInMethod | undefined>(() => {
    if (apiKey) return 'key'

    return signedIn ? 'account' : undefined
  })
  // Switching from a key to the account signs out first, then starts the account sign-in.
  const switching = useRef(false)
  const state = useRuntimeLogin(
    teamId,
    instance,
    (method) => {
      if (method === 'key')
        toast.info(t('API key saved'), t('The connection is checked on the first request.'))
      else if (method === 'account')
        toast.success(t('{name} is now signed in.', { name: instance.label }))
      onClose(true)
    },
    false,
    (restart) => {
      if (switching.current) {
        switching.current = false
        setCurrent(undefined)
        restart()

        return
      }
      toast.success(t('API key removed'), instance.label)
      onClose(false)
    },
    current ?? null,
  )
  // Focus starts in the sign-in, not on the page behind it (or the step before it).
  const body = useRef<HTMLDivElement>(null)

  useEffect(() => body.current?.focus(), [])

  async function close() {
    if (await state.cancel()) onClose(false)
  }

  return (
    <Frame
      open
      onClose={() => void close()}
      title={t('Sign in with {account}', { account })}
      description={instance.label}
      closeOnBackdrop={false}
      footer={<RuntimeLoginActions state={state} onClose={() => void close()} />}
    >
      <div
        ref={body}
        tabIndex={-1}
        className="space-y-5 p-5 outline-none"
        role="status"
        aria-live="polite"
      >
        <RuntimeLoginBody
          teamId={teamId}
          instance={instance}
          state={state}
          {...(current ? { current } : {})}
          onVault={() => {
            toast.success(t('{name} is now signed in.', { name: instance.label }))
            onClose(true)
          }}
          onSignOut={async (next) => {
            switching.current = next
            try {
              await state.submitCode('sign-out')
            } catch (cause) {
              switching.current = false
              toast.apiError(t('Could not remove the API key'), cause)
            }
          }}
        />
      </div>
    </Frame>
  )
}
