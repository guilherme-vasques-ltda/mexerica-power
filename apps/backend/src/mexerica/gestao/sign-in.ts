// The management area's sign-in steps. No session exists yet, so each answers the same whoever
// asks: the code is sent after the answer, a wrong code looks like an unknown address, and a
// session is handed out only once its start is recorded.
import type { finishGestaoPasskey, requestGestaoCode, verifyGestaoCode } from './login'
import type { endGestaoSession } from './sessions'

/** Sign-in steps: no session yet, so they answer the same whoever asks, and are limited per address. */
export type SignIn = {
  action: string
  run: (input: {
    body: Record<string, unknown>
    clientIp: string | undefined
    origin: string
    now: Date
    /** True once the entry is durably recorded. */
    record: (outcome: 'allowed' | 'refused', reason: string) => Promise<boolean>
  }) => Promise<{ status: 200 | 202 | 400 | 503; body: unknown }>
}

const INVALID = { status: 400 as const, body: { error: { code: 'invalid_sign_in' } } }

export function createSignInSteps(deps: {
  requestCode: typeof requestGestaoCode
  verifyCode: typeof verifyGestaoCode
  finishPasskey: typeof finishGestaoPasskey
  endSession: typeof endGestaoSession
}): Record<string, SignIn> {
  const { requestCode, verifyCode, finishPasskey, endSession } = deps
  const text = (value: unknown) => (typeof value === 'string' ? value : '')

  /** The sign-in steps. The code is sent after the answer, so the time says nothing either. */
  return {
    'POST /v1/session/code': {
      action: 'session.code',
      run: ({ body, clientIp, now: at, record: note }) => {
        void requestCode(text(body.email), clientIp, at).then(async (result) => {
          await note('allowed', result === 'sent' ? 'code-requested' : 'code-requested-skipped')
        })

        return Promise.resolve({ status: 202, body: { ok: true } })
      },
    },
    'POST /v1/session/verify': {
      action: 'session.verify',
      run: async ({ body, now: at, record: note }) => {
        const pending = await verifyCode(text(body.email), text(body.code).trim(), at)

        await note(pending ? 'allowed' : 'refused', pending ? 'code-ok' : 'code-invalid')

        return pending ? { status: 200, body: pending } : INVALID
      },
    },
    'POST /v1/session/passkey': {
      action: 'session.passkey',
      run: async ({ body, clientIp, origin, now: at, record: note }) => {
        const session = await finishPasskey(
          body.login,
          body.response,
          origin,
          at,
          undefined,
          clientIp,
        )

        if (!session) {
          await note('refused', 'passkey-invalid')

          return INVALID
        }
        // A session nobody can trace is not handed out.
        if (!(await note('allowed', 'session-started'))) {
          await endSession(session.token, at)

          return { status: 503, body: { error: { code: 'audit_unavailable' } } }
        }

        return { status: 200, body: { session: session.token, expiresAt: session.expiresAt } }
      },
    },
  }
}
