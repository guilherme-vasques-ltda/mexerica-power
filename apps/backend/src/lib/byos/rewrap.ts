// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { sealers } from '@/lib/byos/secrets'
import { users } from '@/lib/identity/shared'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { sealerOf } from '@/lib/personal-credentials/seal'
import { telegramBots } from '@/lib/telegram/store'
import { teamWebhooks } from '@/lib/webhooks/store'
import { whatsappAgents } from '@/lib/whatsapp/store'
import { agentMachines } from '@/mexerica/cloud-agent/store'
import { appleGrants } from '@/mexerica/apple-grants'
import { BOX_ACCOUNT_SEALED, boxAccountsCollection } from '@/mexerica/box-accounts/store'
import { googleRevocations } from '@/mexerica/google-direct-revocations'
import { imageKeyCollection } from '@/mexerica/images/store'
import { ACCOUNT_SEALED, ACCOUNTS, mailAccounts } from '@/mexerica/mail/accounts'
import {
  DRAFT_FILES,
  DRAFT_SEALED,
  DRAFTS,
  mailDraftFiles,
  mailDrafts,
} from '@/mexerica/mail/drafts'
import { pluginConnections, pluginPlans } from '@/mexerica/plugins/store'
import { researchKeyCollection } from '@/mexerica/research/store'
import { transcriptionKeyCollection, voiceKeyCollection } from '@/mexerica/voice/key-store'
import { personalCredentials, teamByosBindings } from '@/models'

import type { EncryptedSecret, SealerName } from '@/lib/byos/secrets'
import type { PersonalCredentialProvider } from '@/models'
import type { Collection, Document } from 'mongodb'

/** The sealer for the envelopes in each team_byos_bindings array. */
export const BINDING_SEALERS: Partial<Record<string, SealerName>> = {
  asanaAccounts: 'asana',
  betterStackIntegrations: 'betterStack',
  cloudflareAccounts: 'cloudflare',
  gitlabAccounts: 'gitlab',
  googleOAuthClient: 'googleOAuthClient',
  grafanaInstances: 'grafana',
  hetznerAccounts: 'hetzner',
  instaboxAccounts: 'instabox',
  jiraSites: 'jira',
  larkApps: 'lark',
  linearWorkspaces: 'linear',
  linodeAccounts: 'linode',
  notionIntegrations: 'notion',
  onpremClusters: 'onprem',
  plaudAccounts: 'plaud',
  posthogIntegrations: 'posthog',
  resendIntegrations: 'resend',
  secureframeIntegrations: 'secureframe',
  sentryAccounts: 'sentry',
  slackWorkspaces: 'slack',
  sonarqubeIntegrations: 'sonarqube',
  tailscaleClients: 'tailscale',
  upstashAccounts: 'upstash',
  uptimeKumaInstances: 'uptimeKuma',
  vantaIntegrations: 'vanta',
  zeaburProviders: 'zeabur',
}

const bindingSealer = (field: string) => BINDING_SEALERS[field]

export type RewrapCounts = {
  /** Already sealed with the current key. */
  current: number
  /** Re-sealed with the current key (or would be, in a dry run). */
  rewrapped: number
  /** Opened by neither key; left alone. */
  failed: number
  /** In a field with no known sealer; left alone. */
  unmapped: number
  /** Changed by someone else between read and write; rerun to pick it up. */
  raced: number
}

export type RewrapUpdate = { path: string; from: EncryptedSecret; to: EncryptedSecret }

function isEnvelope(value: object): value is EncryptedSecret {
  return 'ciphertext' in value && 'authTag' in value && 'iv' in value
}

/** Every envelope inside `value`, with its dotted Mongo path. */
export function findEnvelopes(
  value: unknown,
  path: string,
): { path: string; envelope: EncryptedSecret }[] {
  if (typeof value !== 'object' || value === null) return []
  if (isEnvelope(value)) return [{ path, envelope: value }]
  // Skip ObjectId, Date, Binary and the like: only plain data holds envelopes.
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return []

  return Object.entries(value).flatMap(([key, child]) => findEnvelopes(child, `${path}.${key}`))
}

/** The writes that move one document's envelopes onto their sealer's current key. */
export function planRewrap(
  doc: Document,
  sealerFor: (field: string) => SealerName | undefined,
): { counts: RewrapCounts; updates: RewrapUpdate[] } {
  const counts: RewrapCounts = { current: 0, rewrapped: 0, failed: 0, unmapped: 0, raced: 0 }
  const updates: RewrapUpdate[] = []

  for (const [field, value] of Object.entries(doc)) {
    const found = findEnvelopes(value, field)
    const name = sealerFor(field)

    if (!name) {
      counts.unmapped += found.length
      continue
    }
    for (const { path, envelope } of found) {
      try {
        const to = sealers[name].rewrap(envelope)

        if (to) updates.push({ path, from: envelope, to })
        else counts.current += 1
      } catch {
        counts.failed += 1
      }
    }
  }

  return { counts, updates }
}

type SealerFor = (doc: Document) => (field: string) => SealerName | undefined

async function rewrapCollection(
  collection: Collection,
  sealerFor: SealerFor,
  dryRun: boolean,
): Promise<RewrapCounts> {
  const total: RewrapCounts = { current: 0, rewrapped: 0, failed: 0, unmapped: 0, raced: 0 }

  for await (const doc of collection.find()) {
    const { counts, updates } = planRewrap(doc, sealerFor(doc))

    for (const key of Object.keys(counts) as (keyof RewrapCounts)[]) total[key] += counts[key]
    for (const { path, from, to } of updates) {
      if (dryRun) {
        total.rewrapped += 1
        continue
      }
      // Only replace the exact envelope that was read.
      const res = await collection.updateOne(
        { _id: doc._id, [`${path}.ciphertext`]: from.ciphertext },
        { $set: { [path]: to } },
      )

      total[res.modifiedCount === 1 ? 'rewrapped' : 'raced'] += 1
    }
  }

  return total
}

/** The saved transcription key and a candidate waiting to replace it share the same sealer. */
export const transcriptionKeySealer = sealerForFields('linear', ['secret', 'candidate'])

function sealerForFields(name: SealerName, fields: readonly string[]) {
  return () => (field: string) => (fields.includes(field) ? name : undefined)
}

/**
 * Re-seals every stored BYOK envelope that only a `<KEY>_PREVIOUS` key opens.
 * Covers the durable stores; the TTL-reaped OAuth pending collections are left
 * to expire.
 */
export async function rewrapByokSecrets(options: {
  dryRun: boolean
}): Promise<Record<string, RewrapCounts>> {
  const stores: [name: string, collection: unknown, sealerFor: SealerFor][] = [
    ['team_byos_bindings', teamByosBindings(), () => bindingSealer],
    [
      'personal_credentials',
      personalCredentials(),
      (doc) => (field) =>
        field.startsWith('encrypted')
          ? sealerOf(doc.provider as PersonalCredentialProvider)
          : undefined,
    ],
    ['users', users(), sealerForFields('mfa', ['mfa', 'mfaPending'])],
    [
      'mexerica_cloud_agent_machines',
      agentMachines(),
      sealerForFields('machineAddress', ['encryptedAddress']),
    ],
    ['team_mcp_servers', teamMcpServers(), sealerForFields('customMcp', ['headers'])],
    [
      'team_webhooks',
      teamWebhooks(),
      sealerForFields('webhooks', ['headers', 'signingSecret', 'previousSigningSecret']),
    ],
    [
      'mexerica_box_accounts',
      boxAccountsCollection(),
      sealerForFields(BOX_ACCOUNT_SEALED.sealer, BOX_ACCOUNT_SEALED.fields),
    ],
    ['mexerica_coding_connections', pluginConnections(), sealerForFields('linear', ['secret'])],
    ['mexerica_coding_plans', pluginPlans(), sealerForFields('linear', ['secret'])],
    [
      'mexerica_google_revocations',
      googleRevocations(),
      (doc) => (field) =>
        field === 'encryptedToken'
          ? sealerOf(doc.provider as PersonalCredentialProvider)
          : undefined,
    ],
    [ACCOUNTS, mailAccounts(), sealerForFields(ACCOUNT_SEALED.sealer, ACCOUNT_SEALED.fields)],
    [DRAFTS, mailDrafts(), sealerForFields(DRAFT_SEALED.sealer, DRAFT_SEALED.fields)],
    [DRAFT_FILES, mailDraftFiles(), sealerForFields(DRAFT_SEALED.sealer, DRAFT_SEALED.fields)],
    ['mexerica_apple_grants', appleGrants(), sealerForFields('linear', ['secret'])],
    ['mexerica_voice_keys', voiceKeyCollection(), sealerForFields('linear', ['secret'])],
    ['mexerica_transcription_keys', transcriptionKeyCollection(), transcriptionKeySealer],
    ['mexerica_research_keys', researchKeyCollection(), sealerForFields('linear', ['secret'])],
    ['mexerica_image_keys', imageKeyCollection(), sealerForFields('linear', ['secret'])],
    ['telegram_bots', telegramBots(), sealerForFields('telegram', ['token', 'webhookSecret'])],
    ['whatsapp_agents', whatsappAgents(), sealerForFields('whatsapp', ['token'])],
  ]
  const counts: Record<string, RewrapCounts> = {}

  for (const [name, collection, sealerFor] of stores)
    counts[name] = await rewrapCollection(collection as Collection, sealerFor, options.dryRun)

  return counts
}
