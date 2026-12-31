import { AppError } from '@/lib/errors'
import { NAMES } from '@/lib/personal-credentials/exchange'
import { isMicrosoftProvider } from '@/lib/personal-credentials/microsoft'

import { verifiedLogin } from '../connection-key'
import { personalConnectionAllowed } from '../connection-policy-store'
import { ownPersonalCredentialOptions } from '../personal-credential-options'
import { ownerAccess } from '../personal-owner-access'

import type { PackSource } from '../bot-packs/context'
import type { MethodAccount } from './required-method'
import type { MicrosoftProvider } from '@/lib/personal-credentials/microsoft'

async function canUseMicrosoft(
  { sessionId, teamId, userId }: PackSource,
  provider: MicrosoftProvider,
) {
  try {
    await ownerAccess({ sid: sessionId, tid: teamId, sub: userId, own: userId }, provider)

    return true
  } catch (error) {
    if (error instanceof AppError && error.status === 403) return false
    throw error
  }
}

/** Personal Microsoft selections name a provider. A required method pins a connection within it. */
export async function selectedPackageCredentials(source: PackSource, includeMicrosoft = true) {
  const { sessionId, teamId, userId } = source
  const { listSelectedCredentials } = await import('@/lib/claude-code-preview/credential-listing')
  const credentials = source.topic
    ? []
    : await listSelectedCredentials({ userId, sessionId }, teamId)
  const microsoft: MethodAccount[] = []
  const providers = new Set(
    credentials
      .filter(({ provider }) => provider === 'personal')
      .map(({ id }) => id)
      .filter(isMicrosoftProvider),
  )

  if (includeMicrosoft && providers.size) {
    const [options, allowed] = await Promise.all([
      ownPersonalCredentialOptions(userId, teamId),
      Promise.all(
        [...providers].map(async (provider) => ({
          provider,
          allowed: await canUseMicrosoft(source, provider),
        })),
      ),
    ])
    const active = new Set(allowed.filter((entry) => entry.allowed).map(({ provider }) => provider))
    const choices = options.flatMap(({ id, provider, login, status }) => {
      if (!isMicrosoftProvider(provider) || !active.has(provider)) return []
      const short = id.slice(-8)
      const labels = verifiedLogin(login)
        ? [login, `${login} (your own ${NAMES[provider]})`, short]
        : [`Microsoft account · ${short}`, short]

      return [{ provider, id, labels, status }]
    })
    const checks = await Promise.all(
      choices.map(async ({ provider, id, labels, status }) => {
        if (
          status !== 'connected' ||
          !(await personalConnectionAllowed({ tid: teamId, botId: sessionId }, id))
        )
          return []

        // A closed or disconnected account with the same label still makes that label ambiguous.
        const unique = labels.filter(
          (label) =>
            !choices.some(
              (other) =>
                other.provider === provider &&
                other.id !== id &&
                other.labels.some((value) => value.toLowerCase() === label.toLowerCase()),
            ),
        )

        return [{ provider, id, labels: unique }]
      }),
    )

    microsoft.push(...checks.flat())
  }

  return { credentials, microsoft }
}
