// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** One step of a sign-in that asks before it authorizes (OpenCode, DeepSeek Harness). */
export type RuntimeLoginStep =
  | { kind: 'choose'; message: string; options: { value: string; label: string; hint?: string }[] }
  | { kind: 'input'; message: string; placeholder?: string; secret?: boolean }
  | { kind: 'browser'; url: string; instructions?: string; paste?: 'code' | 'address' }

export type RuntimeLoginStatus = {
  attemptId: string
  /** `signed_out`: the runtime removed the API key it was signed in with, as asked. */
  state: 'starting' | 'awaiting_authorization' | 'connected' | 'signed_out' | 'failed' | 'cancelled'
  verificationUri?: string
  userCode?: string
  authorizationUrl?: string
  step?: RuntimeLoginStep
  modelState?: {
    savedModel: string
    availability: 'available' | 'unavailable' | 'unknown'
  }
  codeSubmitted?: boolean
  /** The computer is installing the agent's CLI before the sign-in starts. */
  installing?: true
  error?: string
  expiresAt: string
}

export function decodeRuntimeLogin(status: RuntimeLoginStatus): RuntimeLoginStatus {
  const { modelState, ...rest } = status

  if (
    status.state !== 'connected' ||
    typeof modelState?.savedModel !== 'string' ||
    !/^[\w.:/@[\]-]{1,200}$/u.test(modelState.savedModel) ||
    !['available', 'unavailable', 'unknown'].includes(modelState.availability)
  )
    return rest

  return {
    ...rest,
    modelState: { savedModel: modelState.savedModel, availability: modelState.availability },
  }
}
