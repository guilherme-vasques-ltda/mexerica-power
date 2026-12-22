// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Deterministic provenance enforcement for Composio catalog action dispatch (MEP-900).
import { AppError } from '@/lib/errors'

import {
  classifyComposioToolProvenance,
  enforceComposioToolProvenanceWithFields,
  resolveProvenanceForClaims,
} from './connector-provenance'
import { validateComposioExecutionArguments } from './connector-provenance-tools'
import { assertGmailReplySource, gmailReplyTarget } from './gmail-reply-source'

import type { CatalogBot, CatalogTool } from './composio-action-parts'
import type { ConnectionEffect } from './connection-policy'
import type { ResolvedProvenance } from './connector-provenance'
import type { ReadThread } from './gmail-reply-source'

const PROVENANCE_CATALOG_TOOLKITS = new Set([
  'gmail',
  'googledrive',
  'googlecalendar',
  'outlook',
  'outlook_calendar',
  'one_drive',
  'onedrive',
  'microsoft_teams',
])

const PROVENANCE_SLUG_PREFIXES = [
  'GMAIL_',
  'GOOGLEDRIVE_',
  'GOOGLECALENDAR_',
  'OUTLOOK_',
  'ONE_DRIVE_',
  'MICROSOFT_TEAMS_',
] as const

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function isProvenanceCatalogAction(toolkit: string, slug: string): boolean {
  if (PROVENANCE_CATALOG_TOOLKITS.has(toolkit.trim().toLowerCase())) return true

  return PROVENANCE_SLUG_PREFIXES.some((prefix) => slug.startsWith(prefix))
}

function declaredProperties(action: CatalogTool): ReadonlySet<string> | null {
  const params = action.input_parameters

  if (!isRecord(params) || !isRecord(params.properties)) return null

  return new Set(Object.keys(params.properties))
}

function fallbackBotLabel(botId: string): string {
  const clean = botId
    .trim()
    .replace(/[^A-Za-z0-9_-]/gu, '')
    .slice(0, 12)

  return clean ? `bot:${clean}` : 'Mexerica'
}

/**
 * Enforces MEP-900 provenance stamping and fail-closed blocking for catalog actions
 * dispatched through POST /composio-catalog-actions/execute.
 */
export async function enforceCatalogActionProvenance(params: {
  bot: CatalogBot
  toolkit: string
  action: CatalogTool
  effects?: readonly ConnectionEffect[] | null
  arguments: Record<string, unknown>
  readThread?: ReadThread
}): Promise<Record<string, unknown>> {
  const { bot, toolkit, action, effects, arguments: rawArgs, readThread } = params
  const declared = declaredProperties(action)
  const isKnownProvider = isProvenanceCatalogAction(toolkit, action.slug)
  const isReadOnly =
    (isKnownProvider && classifyComposioToolProvenance(action.slug) === 'read_only') ||
    Boolean(!isKnownProvider && effects?.length && effects.every((effect) => effect === 'read'))

  if (isReadOnly) {
    validateComposioExecutionArguments({ tool: action.slug, args: rawArgs, declared })

    return rawArgs
  }
  const provenance: ResolvedProvenance = bot.claims
    ? await resolveProvenanceForClaims(bot.claims)
    : { kind: 'automation', origin: 'trigger', botTitle: fallbackBotLabel(bot.botId) }

  if (provenance.kind === 'owner_direct') {
    validateComposioExecutionArguments({ tool: action.slug, args: rawArgs, declared })

    return rawArgs
  }
  if (!isKnownProvider) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      `${action.slug} cannot run without direct owner provenance in automated or third-party turns`,
    )
  }
  const enforced = enforceComposioToolProvenanceWithFields(action.slug, rawArgs, provenance)

  validateComposioExecutionArguments({
    tool: action.slug,
    args: enforced.arguments,
    declared,
    requireSchema: enforced.requireSchema,
    requiredDeclaredFields: enforced.stampedFields,
  })
  const reply = gmailReplyTarget(action.slug, rawArgs)

  if (reply) {
    await assertGmailReplySource({
      target: reply,
      showAddresses: false,
      readThread: readThread ?? (() => Promise.resolve(null)),
    })
  }

  return enforced.arguments
}
