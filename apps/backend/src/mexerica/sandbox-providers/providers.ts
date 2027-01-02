import { agent37 } from '@opencoredev/sandbox-sdk/agent37'
import { archil } from '@opencoredev/sandbox-sdk/archil'
import { baseten } from '@opencoredev/sandbox-sdk/baseten'
import { beam } from '@opencoredev/sandbox-sdk/beam'
import { boxd } from '@opencoredev/sandbox-sdk/boxd'
import { buddy } from '@opencoredev/sandbox-sdk/buddy'
import { daytona } from '@opencoredev/sandbox-sdk/daytona'
import { e2b } from '@opencoredev/sandbox-sdk/e2b'
import { freestyle } from '@opencoredev/sandbox-sdk/freestyle'
import { maritime } from '@opencoredev/sandbox-sdk/maritime'
import { microsandbox } from '@opencoredev/sandbox-sdk/microsandbox'
import { modal } from '@opencoredev/sandbox-sdk/modal'
import { railway } from '@opencoredev/sandbox-sdk/railway'
import { sandboxer } from '@opencoredev/sandbox-sdk/sandboxer'
import { styne } from '@opencoredev/sandbox-sdk/styne'
import { superserve } from '@opencoredev/sandbox-sdk/superserve'
import { tenki } from '@opencoredev/sandbox-sdk/tenki'
import { upstash } from '@opencoredev/sandbox-sdk/upstash'
import { vercel } from '@opencoredev/sandbox-sdk/vercel'
import { z } from 'zod'

import { AppError } from '@/lib/errors'

import type { Provider } from '@opencoredev/sandbox-sdk/provider'

// Multi-part credentials use one sealed account entry. Accept fields explicitly so the input
// can never supply a custom endpoint, transport, image or credentials from the server.
const field = z.string().trim().min(1).regex(/^\S+$/u)
const rejected = () =>
  new AppError(400, 'box_account_key_rejected', 'Check the provider credentials.')

function credentials<T extends z.ZodRawShape>(text: string, shape: T) {
  try {
    return z.object(shape).strict().parse(JSON.parse(text))
  } catch {
    throw rejected()
  }
}

function key(text: string): string {
  const result = field.safeParse(text)

  if (!result.success || result.data.startsWith('{')) throw rejected()

  return result.data
}

export function vercelCredentials(text: string) {
  return credentials(text, { token: field, projectId: field, teamId: field })
}

export function railwayCredentials(text: string) {
  return credentials(text, { token: field, environmentId: field })
}

export function beamCredentials(text: string) {
  return credentials(text, { token: field, workspaceId: field })
}

const providers = {
  agent37: (text) =>
    agent37({
      apiKey: key(text),
      baseUrl: 'https://api.agent37.com',
      execUrl: 'https://sandbox.agent37.app',
    }),
  archil: (text) => archil({ apiKey: key(text), region: 'aws-us-east-1' }),
  baseten: (text) => baseten({ apiKey: key(text) }),
  beam: (text) => beam(beamCredentials(text)),
  boxd: (text) => boxd({ apiKey: key(text), baseUrl: 'https://boxd.sh:9443' }),
  buddy: (text) =>
    buddy({
      ...credentials(text, { token: field, workspace: field }),
      project: '',
      region: 'US',
      baseUrl: 'https://api.buddy.works',
    }),
  daytona: (text) =>
    daytona({ apiKey: key(text), apiUrl: 'https://app.daytona.io/api', target: 'us' }),
  e2b: (text) => e2b({ apiKey: key(text), domain: 'e2b.app', apiUrl: 'https://api.e2b.app' }),
  freestyle: (text) => freestyle({ apiKey: key(text) }),
  maritime: (text) => maritime({ apiKey: key(text), baseUrl: 'https://api.maritime.sh' }),
  microsandbox: (text) =>
    microsandbox({ apiKey: key(text), baseUrl: 'https://api.microsandbox.dev' }),
  modal: (text) => modal(credentials(text, { tokenId: field, tokenSecret: field })),
  railway: (text) => railway(railwayCredentials(text)),
  sandboxer: (text) =>
    sandboxer({ apiKey: key(text), baseUrl: 'https://sandboxer.com/api/v1', monitoring: false }),
  styne: (text) => styne({ apiKey: key(text), baseUrl: 'https://api.styne.ai' }),
  superserve: (text) =>
    superserve({ apiKey: key(text), baseUrl: 'https://api.superserve.ai', installPython: true }),
  tenki: (text) => tenki({ apiKey: key(text) }),
  upstash: (text) =>
    upstash({
      apiKey: key(text),
      baseUrl: 'https://us-east-1.box.upstash.com',
      enableTelemetry: false,
    }),
  vercel: (text) =>
    vercel({
      ...vercelCredentials(text),
      persistent: true,
    }),
} satisfies Record<string, (key: string) => Provider>

export type SdkName = keyof typeof providers
export const sdkNames = Object.keys(providers) as SdkName[]

export function providerFor(provider: string, apiKey: string): Provider {
  if (!Object.hasOwn(providers, provider))
    throw new AppError(400, 'box_provider_unknown', 'This server has no such cloud provider.')

  return providers[provider as SdkName](apiKey)
}

/** The server still owns expiry. An idle timer is not an absolute deadline. */
export function createLimits(provider: string, seconds: number) {
  if (!Number.isSafeInteger(seconds) || seconds < 1)
    throw new AppError(400, 'box_deadline', 'Choose a positive computer lifetime.')
  const timeoutMs = seconds * 1000

  switch (provider) {
    case 'upstash':
    case 'sandboxer':
    case 'superserve':
      return {}
    case 'agent37':
      return { idleTimeoutMs: Math.max(300000, Math.min(timeoutMs, 86400000)) }
    case 'buddy':
    case 'railway':
      return { idleTimeoutMs: timeoutMs }
    case 'archil':
    case 'daytona':
      return { timeoutMs: Math.max(timeoutMs, 60000) }
    default:
      return { timeoutMs }
  }
}
