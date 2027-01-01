// Step-up re-authentication (#1054): with two-factor authentication on, a sensitive action needs a
// code from the last thirty minutes, and what cannot be undone or opens a new way into the account one
// from the last ten. The time that passed is set in the database, as the clock would.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { turnOffMfa, turnOnMfa } from './mfa-fixture.ts'
import { artifacts, until } from './processes.ts'
import { openConnectors } from './ui.ts'

import type { Client } from './binding-access-scenarios.ts'
import type { Stack } from './stack.ts'
import type { Scenario } from './ui.ts'

const BACKEND_DIR = resolve(import.meta.dirname, '../../apps/backend')

/** Moves every sign-in of `email` (and its last code) `minutes` into the past. */
export function signedInAgo(mongoUri: string, email: string, minutes: number): void {
  const run = `
    import { MongoClient } from 'mongodb'
    const [uri, email, minutes] = process.argv.slice(1)
    const client = await new MongoClient(uri).connect()
    const db = client.db('nuphos_e2e')
    const user = await db.collection('users').findOne({ email })
    const at = new Date(Date.now() - Number(minutes) * 60_000)
    await db.collection('user_sessions').updateMany(
      { userId: user._id.toHexString() },
      { $set: { createdAt: at, verifiedAt: at } },
    )
    await client.close()`

  execFileSync('bun', ['-e', run, mongoUri, email, String(minutes)], {
    cwd: BACKEND_DIR,
    timeout: 10_000,
  })
}

/** The short-lived token the backend gives an agent run, signed the way it signs one. */
function agentRunToken(mongoUri: string, email: string): string {
  const run = `
    import { MongoClient } from 'mongodb'
    import { signNuphosToken } from './src/lib/identity/token.ts'
    const [uri, email] = process.argv.slice(1)
    const client = await new MongoClient(uri).connect()
    const user = await client.db('nuphos_e2e').collection('users').findOne({ email })
    await client.close()
    console.log(signNuphosToken(user._id.toHexString(), 60 * 60))`

  return execFileSync('bun', ['-e', run, mongoUri, email], {
    cwd: BACKEND_DIR,
    timeout: 10_000,
    // The backend's own config, which signing reads.
    env: {
      ...process.env,
      MONGODB_URI: mongoUri,
      NUPHOS_JWT_SECRET: 'local-e2e-jwt-secret-not-a-production-credential',
    },
  })
    .toString()
    .trim()
}

/** Signs `email` in with a fresh session and an email code. */
export async function signIn(stack: Stack, email: string): Promise<Client> {
  const anonymous = client(stack.apiUrl, '')
  const before = stack.signInCode(email)

  await anonymous('POST', '/auth/email/request-code', { email })
  await until(`a new sign-in code for ${email}`, async () => {
    const code = stack.signInCode(email)

    return code !== undefined && code !== before
  })
  const verified = await anonymous('POST', '/auth/email/verify-code', {
    email,
    code: stack.signInCode(email),
  })

  must(verified.status === 200, `a sign-in, got ${String(verified.status)}: ${verified.text}`)

  return client(stack.apiUrl, (verified.body as { token: string }).token)
}

const errorCode = (reply: { body: unknown }) =>
  (reply.body as { error?: { code?: string; details?: { method?: string } } } | null)?.error

function mustAskForCode(reply: { status: number; body: unknown; text: string }, what: string) {
  must(
    reply.status === 403 &&
      errorCode(reply)?.code === 'reauth_required' &&
      errorCode(reply)?.details?.method === 'mfa',
    `${what} to ask for a code (403 reauth_required, method mfa), got ${String(reply.status)}: ${reply.text}`,
  )
}

/** Past authentication and the step-up check: the route's own body check answers. */
function mustNotAsk(reply: { status: number; body: unknown; text: string }, what: string) {
  must(
    reply.status === 400 && errorCode(reply)?.code === 'validation_error',
    `${what} to reach the route without a code (400 validation_error), got ${String(reply.status)}: ${reply.text}`,
  )
}

// The refusals these scenarios ask for: a code, or (once past it) the empty body.
export const REFUSALS = /"error_code":"(reauth_required|validation_error)"/

/** The MFA account the API scenarios share. */
let account: { email: string; as: Client; teamId: string; agentToken: string } | undefined

export const stepUpScenarios: Scenario[] = [
  {
    name: 'with two-factor on, a sensitive action asks for a code, passes after one, and asks again once its ten or thirty minutes are over',
    expected: REFUSALS,
    run: async (_page, stack) => {
      const email = `e2e-mfa-${String(Date.now())}@example.com`
      const as = await signIn(stack, email)
      const teamId = (
        (await as('POST', '/teams', { name: 'E2E two-factor' })).body as { team: { id: string } }
      ).team.id
      const authenticator = await turnOnMfa(as)
      const mint = () =>
        as('POST', '/auth/cli-tokens', { teamId, name: 'E2E step-up', kind: 'agent' })
      // Connecting a credential; the body is checked only after the code.
      const connect = () => as('POST', `/teams/${teamId}/database-connections`, {})

      signedInAgo(stack.mongoUri, email, 31)
      mustAskForCode(await mint(), 'creating a CLI token')
      mustAskForCode(await connect(), 'connecting a credential')

      const reauth = await as('POST', '/auth/mfa/reauth', { code: await authenticator.code() })

      must(reauth.status === 204, `the code to be accepted, got ${reauth.text}`)
      const minted = await mint()

      must(minted.status === 201, `the CLI token after the code, got ${minted.text}`)
      mustNotAsk(await connect(), 'connecting a credential after the code')
      const addPasskey = () => as('POST', '/auth/mfa/passkeys/options', {})
      const passkey = await addPasskey()

      must(passkey.status === 200, `a new passkey to start after the code, got ${passkey.text}`)

      signedInAgo(stack.mongoUri, email, 11)
      const later = await mint()

      must(later.status === 201, `the CLI token 11 minutes after the code, got ${later.text}`)
      mustNotAsk(await connect(), 'connecting a credential 11 minutes after the code')
      mustAskForCode(await addPasskey(), 'adding a passkey 11 minutes after the code')
      mustAskForCode(
        await as('POST', `/teams/${teamId}/transfer-ownership`, {}),
        'transferring the team 11 minutes after the code',
      )
      mustAskForCode(
        await as('DELETE', `/teams/${teamId}`),
        'deleting the team 11 minutes after the code',
      )
      mustAskForCode(
        await as('POST', '/auth/account-deletion', {}),
        'deleting the account 11 minutes after the code',
      )

      signedInAgo(stack.mongoUri, email, 31)
      mustAskForCode(await mint(), 'creating a CLI token 31 minutes after the code')
      mustAskForCode(await connect(), 'connecting a credential 31 minutes after the code')
      account = { email, as, teamId, agentToken: (minted.body as { token: string }).token }
    },
  },
  {
    name: 'without two-factor, a sensitive action never asks for a code',
    expected: REFUSALS,
    run: async (_page, stack) => {
      const email = `e2e-no-mfa-${String(Date.now())}@example.com`
      const as = await signIn(stack, email)
      const teamId = (
        (await as('POST', '/teams', { name: 'E2E no two-factor' })).body as { team: { id: string } }
      ).team.id

      signedInAgo(stack.mongoUri, email, 60)
      const minted = await as('POST', '/auth/cli-tokens', { teamId, name: 'E2E no step-up' })

      must(minted.status === 201, `a CLI token without a code, got ${minted.text}`)
      mustNotAsk(
        await as('POST', `/teams/${teamId}/database-connections`, {}),
        'connecting a credential',
      )
    },
  },
  {
    name: 'database connection changes ask an old session for a code and refuse agent credentials',
    expected:
      /"method":"POST","path":"\/teams\/[a-f0-9]{24}\/database-connections","status":403,"error_code":"(?:reauth_required|cli_token_forbidden)"/,
    run: async (_page, stack) => {
      must(account !== undefined, 'the two-factor scenario to have run first')
      const { email, as, teamId, agentToken } = account
      const connect = (token: string) =>
        client(stack.apiUrl, token)('POST', `/teams/${teamId}/database-connections`, {})

      // The session is past its thirty minutes, so the same request asks it for a code.
      mustAskForCode(
        await as('POST', `/teams/${teamId}/database-connections`, {}),
        'the old session',
      )
      for (const [name, token] of [
        ['the CLI agent token', agentToken],
        ['the agent run', agentRunToken(stack.mongoUri, email)],
      ] as const) {
        const reply = await connect(token)

        must(
          reply.status === 403 && errorCode(reply)?.code === 'cli_token_forbidden',
          `${name} to be forbidden, got ${String(reply.status)} ${errorCode(reply)?.code ?? ''}`,
        )
      }
    },
  },
  {
    name: 'Desktop asks for a code before connecting Cloudflare, and the connection starts after it',
    expected: REFUSALS,
    run: async (page, stack) => {
      // A fresh sign-in may turn two-factor on; the app's own sign-in is then made old.
      const as = await signIn(stack, stack.email)
      const authenticator = await turnOnMfa(as)

      try {
        signedInAgo(stack.mongoUri, stack.email, 31)
        // The scenario before leaves its error toast up; it would cover these shots.
        const toasts = page.getByRole('region', { name: 'Notifications' })

        for (const dismiss of await toasts.getByLabel('Dismiss', { exact: true }).all()) {
          await dismiss.click()
        }
        // The newest Cloudflare authorization the backend has started.
        const started = stack.cloudflareState()

        const catalog = await openConnectors(page)

        await catalog.getByRole('button', { name: /^Open Cloudflare(?: ·|$)/ }).click()
        await catalog.getByRole('button', { name: 'Connect', exact: true }).click()
        const dialog = page.getByRole('dialog', { name: 'Connect Cloudflare', exact: true })

        await dialog
          .getByRole('button', { name: /^(?:CLOUDFLARE )?Connect with Cloudflare$/ })
          .click()
        const prompt = page.getByRole('dialog', { name: 'Confirm it’s you' })

        await prompt.waitFor()
        await page.screenshot({ path: `${artifacts}/step-up-prompt.png` })
        must(stack.cloudflareState() === started, 'no authorization to start before the code')
        // The sixth digit submits the code, and the app sends the request again.
        await prompt.locator('input[placeholder="000000"]').fill(await authenticator.code())
        await prompt.waitFor({ state: 'detached' })
        await until(
          'the authorization to start after the code',
          async () => stack.cloudflareState() !== started,
        )
        await page.screenshot({ path: `${artifacts}/step-up-continued.png` })

        await page.keyboard.press('Escape')
        await dialog.waitFor({ state: 'detached' })
        await openConnectors(page)
      } finally {
        await turnOffMfa(as, authenticator)
      }
    },
  },
]
