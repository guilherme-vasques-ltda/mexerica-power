// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { parseAtlasError } from '../api/errors.ts'

/**
 * Step-up re-authentication. With two-factor authentication on, some actions
 * answer `403 reauth_required` (`method: mfa`) unless the session entered a code
 * in the last few minutes. Every API method is wrapped so that such a failure
 * asks for a code (the dialog registered with `onStepUp`) and, once it is
 * accepted, runs the call again. Calls that need it at the same time share one
 * prompt.
 * An account without two-factor authentication signs in again instead, where the
 * server asks for it (connecting another AI from the web).
 */
export type StepUpKind = 'mfa' | 'sign_in'
type Ask = (kind: StepUpKind) => Promise<boolean>

/** Their window says why first, and asks from its own button. */
const ASKS_ITSELF = new Set(['atlasStartRuntimeLogin'])

let ask: Ask | null = null
let pending: Promise<boolean> | null = null

export function onStepUp(handler: Ask | null): void {
  ask = handler
}

export function stepUpKind(error: unknown): StepUpKind | null {
  const { code, details } = parseAtlasError(error)

  if (code === 'web_ai_confirmation_required') return 'sign_in'

  return code === 'reauth_required' &&
    (details as { method?: unknown } | undefined)?.method === 'mfa'
    ? 'mfa'
    : null
}

/** The challenge a sign-in answered with when the account has two-factor authentication on. */
export function mfaChallenge(error: unknown): string | null {
  const { code, details } = parseAtlasError(error)
  const token = (details as { mfaToken?: unknown } | undefined)?.mfaToken

  return code === 'mfa_required' && typeof token === 'string' ? token : null
}

export function askStepUp(kind: StepUpKind): Promise<boolean> {
  if (!ask) return Promise.resolve(false)
  pending ??= ask(kind).finally(() => {
    pending = null
  })

  return pending
}

export function withStepUp<T extends Record<string, unknown>>(methods: T): T {
  return Object.fromEntries(
    Object.entries(methods).map(([name, value]) => {
      if (typeof value !== 'function' || ASKS_ITSELF.has(name)) return [name, value]
      const method = value as (...args: unknown[]) => unknown

      return [
        name,
        (...args: unknown[]) => {
          const result = method(...args)

          if (typeof (result as PromiseLike<unknown> | null)?.then !== 'function') return result

          return Promise.resolve(result).catch(async (error: unknown) => {
            const kind = stepUpKind(error)

            if (!kind || !(await askStepUp(kind))) throw error

            return method(...args)
          })
        },
      ]
    }),
  ) as T
}
