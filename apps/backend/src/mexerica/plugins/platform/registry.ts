import { validateManifest } from '@mexerica/plugin-sdk'

import { mailManifest } from '../../mail/manifest'
import { providers } from '../contract'

import type { PluginManifest, PluginManifestInput } from '@mexerica/plugin-sdk'

export type Rejected = { id?: string; issues: string[] }
export type Registry = { entries: PluginManifest[]; rejected: Rejected[] }

const DELEGATION_NAMES: Record<(typeof providers)[number], string> = {
  capy: 'Capy',
  devin: 'Devin',
  cursor: 'Cursor',
  paradev: 'Paradev',
  t3: 'T3',
  cloudroom: 'Cloudroom',
}

const delegation = (provider: (typeof providers)[number]): PluginManifestInput => ({
  schemaVersion: 1,
  apiVersion: 1,
  id: `mexerica.${provider}`,
  name: DELEGATION_NAMES[provider],
  description: `Delegates coding work to ${DELEGATION_NAMES[provider]}.`,
  version: '1.0.0',
  origin: 'builtin',
  kind: ['delegation'],
  entry: { backend: `mexerica.${provider}` },
  permissions: [
    {
      operation: 'create',
      resource: 'coding task',
      scopes: ['team', 'user', 'bot'],
      purpose: 'Start and follow coding tasks the bot delegates.',
    },
  ],
})

export const WHATSAPP_ID = 'mexerica.whatsapp'
export const GMAIL_ID = 'mexerica.gmail'

export const officialDescriptors: readonly PluginManifestInput[] = [
  ...providers.map(delegation),
  {
    schemaVersion: 1,
    apiVersion: 1,
    id: WHATSAPP_ID,
    name: 'WhatsApp',
    description: 'Lets a bot read and answer its own WhatsApp number.',
    version: '1.0.0',
    origin: 'builtin',
    kind: ['channel'],
    entry: { backend: WHATSAPP_ID },
    permissions: [
      {
        operation: 'send',
        resource: 'WhatsApp message',
        scopes: ['team', 'user', 'bot', 'channel'],
        purpose: 'Read and answer messages on the linked number.',
      },
    ],
  },
  {
    schemaVersion: 1,
    apiVersion: 1,
    id: GMAIL_ID,
    name: 'Gmail',
    description: 'Gives a bot access to the Gmail accounts its owner allows.',
    version: '1.0.0',
    origin: 'builtin',
    kind: ['connector'],
    entry: { backend: GMAIL_ID },
    permissions: [
      {
        operation: 'read',
        resource: 'Gmail message',
        scopes: ['user', 'bot'],
        purpose: 'Read mail from the accounts the owner connected.',
      },
      {
        operation: 'send',
        resource: 'Gmail message',
        scopes: ['user', 'bot'],
        purpose: 'Send mail after the owner approves it.',
      },
    ],
  },
  mailManifest,
]

const idOf = (candidate: unknown) =>
  typeof candidate === 'object' &&
  candidate !== null &&
  typeof (candidate as { id?: unknown }).id === 'string'
    ? (candidate as { id: string }).id.slice(0, 80)
    : undefined

export function buildRegistry(candidates: readonly unknown[]): Registry {
  const entries: PluginManifest[] = []
  const rejected: Rejected[] = []
  const seen = new Set<string>()

  for (const candidate of candidates) {
    const result = validateManifest(candidate)

    if (!result.ok) {
      rejected.push({ id: idOf(candidate), issues: result.issues })
    } else if (seen.has(result.manifest.id)) {
      rejected.push({ id: result.manifest.id, issues: ['duplicate id'] })
    } else {
      seen.add(result.manifest.id)
      entries.push(result.manifest)
    }
  }

  return { entries, rejected }
}

export const officialRegistry = (): Registry => buildRegistry(officialDescriptors)
