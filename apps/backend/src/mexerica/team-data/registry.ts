/* eslint-disable max-lines -- the registry lists one entry per Mexerica collection */
// Mexerica collections: team ZIP import/export and team or account deletion (MEP-183).
// Every collection Mexerica creates is listed here; registry.test.ts fails on one that is not.
import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'
import { users } from '@/lib/identity/shared'

import { eraseFallbackSettings } from '../ai-fallback/store'
import { AUTO_COMPACTION_COLLECTION, eraseAutoCompaction } from '../auto-compaction/settings'
import { PLUGINS_BRAND_NAME } from '../brand'
import {
  deleteAllComposioConnections,
  deleteTeamComposioConnections,
} from '../composio-connection-flow'
import { composioConnections } from '../composio-connections'
import { allBotsOf } from '../connection-policy-store'
import { eraseGoogleRevocations } from '../google-direct-revocations'
import { eraseResponseStyle, RESPONSE_STYLE_COLLECTION } from '../response-style/store'
import { OWED_WAKES_TEAM_DATA } from '../owed-wakes/store'
import { ROUTINE_NOTICE_DATA } from '../routine-notices/store'
import { TEAM_NOTICE_TEAM_DATA } from '../team-notice/store'
import { memberBlocks } from '../moderation/blocks'
import { moderationReports } from '../moderation/queue'
import { outcomes, PAGE_OUTCOMES_COLLECTION } from '../pages/outcomes/store'

import { ADMIN_DATA } from './admin-data'
import { APPROVAL_DATA } from './approval-data'
import { BOT_DELETION_TEAM_DATA } from './bot-deletion-data'
import { BOT_DISPATCH_TEAM_DATA } from './bot-dispatch-data'
import { BOT_PACKAGES_TEAM_DATA } from './bot-packages-data'
import { BOT_QUESTIONS_TEAM_DATA, QUESTION_STARTS_TEAM_DATA } from './bot-questions-data'
import { BOT_PACKS_TEAM_DATA } from './bot-packs-data'
import { BOX_ACCOUNTS_TEAM_DATA } from './box-accounts-data'
import { CALENDAR_TEAM_DATA } from './calendly-data'
import { CHAT_PREVIEW_TEAM_DATA } from './chat-preview-data'
import { CHAT_RECEIPT_TEAM_DATA } from './chat-receipt-data'
import { GUEST_FOLDERS_DATA } from './guest-folders-data'
import { CLOUD_AGENT_DATA } from './cloud-agent-data'
import { CLOUD_RECOVERY_DATA } from './cloud-recovery-data'
import { CLOUD_MACHINES_TEAM_DATA } from './cloud-machines-data'
import { CLOUD_STOCK_TEAM_DATA } from './cloud-stock-data'
import { CLOUD_HISTORY_TEAM_DATA } from './cloud-history-data'
import { CLOUD_SALE_SIMULATOR_TEAM_DATA } from './cloud-sale-simulator-data'
import { CODING_PLUGIN_DATA } from './coding-plugin-data'
import { COMPOSIO_SERVER_DATA } from './composio-server-data'
import { MODEL_CATALOG_DATA } from './model-catalog-data'
import { COMPUTER_ACCESS_TEAM_DATA } from './computer-access-data'
import { CONNECTION_NAMES_TEAM_DATA } from './connection-names-data'
import { CONVERSATION_FILE_MOVES_TEAM_DATA } from './conversation-file-moves-data'
import { DEVICE_APPS_TEAM_DATA } from './device-apps-data'
import { EXTERNAL_MCP_TEAM_DATA } from './external-mcp-data'
import { BOT_COMPARISON_TEAM_DATA } from './bot-comparison-data'
import { BOT_INTERVIEW_TEAM_DATA } from './bot-interview-data'
import { FEATURE_TEAM_DATA } from './feature-data'
import { GITHUB_ACCOUNT_RULES_TEAM_DATA } from './github-account-rules-data'
import { GOOGLE_LINK_TEAM_DATA } from './google-link-data'
import { IMAGES_TEAM_DATA } from './images-data'
import { INSTRUCTION_VERSIONS_TEAM_DATA } from './instruction-versions-data'
import { LINEAR_TEAM_DATA } from './linear-data'
import { CONNECTOR_USAGE_TEAM_DATA } from './connector-usage-data'
import { TODOIST_TEAM_DATA } from './todoist-data'
import { PERSONAL_INBOX_TEAM_DATA } from './personal-inbox-data'
import { MCP_CALL_AUDIT_TEAM_DATA } from './mcp-call-audit-data'
import { MCP_ICONS_TEAM_DATA } from './mcp-icons-data'
import { MAIL_TEAM_DATA } from './mail-data'
import { MCP_EXTRAS_DATA } from './mcp-extras-data'
import { MEMORY_DATA } from './memory-data'
import { OFFICIAL_MCP_TEAM_DATA } from './official-mcp-data'
import { PLUGIN_PLATFORM_DATA } from './plugin-platform-data'
import { OPENAI_ASYNC_TEAM_DATA } from './openai-async-data'
import { OTTO_TEAM_DATA } from './otto-data'
import { PERSONAL_WORK_TEAM_DATA } from './personal-work-data'
import {
  PROJECT_ISSUE_CONSENTS_TEAM_DATA,
  PROJECT_ISSUE_LINKS_TEAM_DATA,
  PROJECT_ISSUE_TASKS_TEAM_DATA,
} from './project-issues-data'
import { PROTOTYPES_TEAM_DATA } from './prototypes-data'
import { OUTSIDE_CHECK_DATA } from './outside-check-data'
import { RESEARCH_TEAM_DATA } from './research-data'
import { REWIND_TEAM_DATA } from './rewind-data'
import { SEARCH_TEAM_DATA } from './search-data'
import {
  eraseDepartureMarks,
  eraseTeamLock,
  noRevocationLeft,
  sameTeam,
  signInErasers,
  sweepErasedAccounts,
  teamPrefix,
} from './sign-in-erasure'
import { SKYBERGA_TEAM_DATA } from './skyberga-data'
import { SPECIALISTS_TEAM_DATA } from './specialists-data'
import { ITEM_JOBS_TEAM_DATA } from './item-jobs-data'
import { TURN_PAUSE_TEAM_DATA } from './turn-pause-data'
import { VAULT_ENTRIES_TEAM_DATA } from './vault-entries-data'
import { VOICE_TEAM_DATA } from './voice-data'
import { WHATSAPP_TEAM_DATA } from './whatsapp-data'
import { WORKFLOWS_TEAM_DATA } from './workflows-data'
import { X_BOT_TEAM_DATA } from './x-bot-data'

import type { Exclusion } from '@/lib/team-migration/report'
import type { ClientSession } from 'mongodb'

import type { TeamDataEntry } from './types'

export type { TeamDataEntry }

const collection = (name: string) =>
  db().collection<{ _id: string } & Record<string, unknown>>(name)

export { signInErasers }

const signIns = signInErasers(deleteTeamComposioConnections, deleteAllComposioConnections)

/** The account itself was erased, so nothing can write for it again. */
export const identityGone = async (userId: string) =>
  ObjectId.isValid(userId) &&
  !(await users().findOne({ _id: new ObjectId(userId) }, { projection: { _id: 1 } }))

export const MEXERICA_TEAM_DATA: TeamDataEntry[] = [
  ROUTINE_NOTICE_DATA,
  {
    collection: 'mexerica_moderation_reports',
    holds: 'Content reports and decisions without evidence',
    exported: false,
    why: 'Reports are private to the operator, not shared team work',
    expiresWithin: '30 days for evidence and up to 13 months for a decision',
    eraseTeam: (teamId) => moderationReports().deleteMany({ 'evidence.teamId': teamId }),
    eraseAccount: (userId) =>
      moderationReports().deleteMany({
        $or: [
          { 'evidence.userId': userId },
          { 'evidence.target.accountId': userId },
          { 'evidence.target.ownerId': userId },
        ],
      }),
  },
  {
    collection: 'mexerica_member_blocks',
    holds: 'Blocks between people in a team',
    exported: false,
    why: 'A personal safety setting, not shared work',
    eraseTeam: (teamId) => memberBlocks().deleteMany({ teamId }),
    eraseAccount: (userId) =>
      memberBlocks().deleteMany({ $or: [{ userId }, { memberId: userId }] }),
  },
  ...PERSONAL_WORK_TEAM_DATA,
  PROTOTYPES_TEAM_DATA,
  {
    collection: PAGE_OUTCOMES_COLLECTION,
    holds: 'Private goals, manual measurements and decisions linked to a published page revision',
    exported: false,
    why: 'Private to the account that published the page',
    eraseTeam: (teamId) => outcomes().deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => outcomes().deleteMany({ userId }),
  },
  ...SKYBERGA_TEAM_DATA,
  ...SPECIALISTS_TEAM_DATA,
  ...CHAT_RECEIPT_TEAM_DATA,
  ...GUEST_FOLDERS_DATA,
  ...OWED_WAKES_TEAM_DATA,
  ...CODING_PLUGIN_DATA,
  ...PLUGIN_PLATFORM_DATA,
  ...MAIL_TEAM_DATA,
  ...APPROVAL_DATA,
  ...BOT_DISPATCH_TEAM_DATA,
  ...BOT_PACKAGES_TEAM_DATA,
  ...BOT_PACKS_TEAM_DATA,
  ...OFFICIAL_MCP_TEAM_DATA,
  ...OPENAI_ASYNC_TEAM_DATA,
  ...CALENDAR_TEAM_DATA,
  ...OTTO_TEAM_DATA,
  ...LINEAR_TEAM_DATA,
  PROJECT_ISSUE_LINKS_TEAM_DATA,
  PROJECT_ISSUE_CONSENTS_TEAM_DATA,
  PROJECT_ISSUE_TASKS_TEAM_DATA,
  ...TODOIST_TEAM_DATA,
  ...PERSONAL_INBOX_TEAM_DATA,
  ...BOT_DELETION_TEAM_DATA,
  BOT_QUESTIONS_TEAM_DATA,
  QUESTION_STARTS_TEAM_DATA,
  BOT_INTERVIEW_TEAM_DATA,
  BOT_COMPARISON_TEAM_DATA,
  INSTRUCTION_VERSIONS_TEAM_DATA,
  ...CONNECTION_NAMES_TEAM_DATA,
  ...GITHUB_ACCOUNT_RULES_TEAM_DATA,
  ...CONVERSATION_FILE_MOVES_TEAM_DATA,
  ...MCP_ICONS_TEAM_DATA,
  ...EXTERNAL_MCP_TEAM_DATA,
  ...MCP_CALL_AUDIT_TEAM_DATA,
  ...CONNECTOR_USAGE_TEAM_DATA,
  ...CHAT_PREVIEW_TEAM_DATA,
  ...CLOUD_MACHINES_TEAM_DATA,
  ...CLOUD_STOCK_TEAM_DATA,
  ...CLOUD_HISTORY_TEAM_DATA,
  ...CLOUD_SALE_SIMULATOR_TEAM_DATA,
  CLOUD_RECOVERY_DATA,
  ...BOX_ACCOUNTS_TEAM_DATA,
  ...TURN_PAUSE_TEAM_DATA,
  TEAM_NOTICE_TEAM_DATA,
  ...ITEM_JOBS_TEAM_DATA,
  {
    collection: AUTO_COMPACTION_COLLECTION,
    holds: 'The team’s automatic conversation compaction preference',
    exported: false,
    why: 'The compatible team ZIP does not carry this preference; the destination uses its defaults',
    eraseTeam: eraseAutoCompaction,
  },
  {
    collection: RESPONSE_STYLE_COLLECTION,
    holds: 'The team’s default response style for its agents',
    exported: false,
    why: 'The compatible team ZIP does not carry this text; the destination uses the default style',
    eraseTeam: eraseResponseStyle,
  },
  {
    collection: 'mexerica_ai_fallback_settings',
    holds: 'The equivalent models the team chooses for automatic AI switching',
    exported: false,
    why: 'It names connections that are not migrated',
    eraseTeam: eraseFallbackSettings,
  },
  {
    collection: 'mexerica_composio_connections',
    holds: `Each person's ${PLUGINS_BRAND_NAME} sign-ins in a team`,
    exported: false,
    why: 'A sign-in to another service is a credential',
    // One line for the whole team: the exporter does not see which services each member connected.
    reconnect: async (teamId, session) =>
      (await composioConnections().findOne(
        { teamId: sameTeam(teamId) },
        { session, projection: { _id: 1 } },
      ))
        ? [
            {
              category: 'mexerica:plugins-connection',
              reason: `${PLUGINS_BRAND_NAME} sign-ins are personal credentials and are not migrated`,
              nextAction: `Each member connects their services again through ${PLUGINS_BRAND_NAME}, names them and chooses again which Bots may use them`,
            },
          ]
        : [],
    ...signIns,
  },
  {
    collection: 'mexerica_composio_connection_pending',
    holds: 'Sign-ins started and not finished, and revocations still to confirm',
    exported: false,
    why: 'Work in progress against another service',
    ...signIns,
  },
  {
    collection: 'mexerica_composio_revocations',
    holds: `Accounts still to delete at ${PLUGINS_BRAND_NAME} after someone left a team`,
    exported: false,
    why: 'Work in progress against another service',
    // A revocation the provider has not confirmed holds the receipt, failed ones included.
    eraseTeam: (teamId) => noRevocationLeft({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => noRevocationLeft({ userId: sameTeam(userId) }),
  },
  {
    collection: 'mexerica_google_revocations',
    holds:
      'Sealed Google tokens still to revoke after a member disconnected, or a team replaced or removed its own Google OAuth client',
    exported: false,
    why: 'Work in progress against another service',
    eraseTeam: (teamId) => eraseGoogleRevocations({ teamId }),
    eraseAccount: (userId) => eraseGoogleRevocations({ userId }),
  },
  {
    collection: 'mexerica_composio_departures',
    holds: 'When each person left each team, so a late sign-in is refused',
    exported: false,
    why: 'Internal guard',
    eraseTeam: eraseDepartureMarks,
    sweep: sweepErasedAccounts,
    eraseAccount: async (userId) => {
      if (await identityGone(userId))
        await collection('mexerica_composio_departures').deleteMany({ userId: sameTeam(userId) })
    },
  },
  {
    collection: 'mexerica_composio_members',
    holds: 'A counter per person, and per team, that serializes their sign-ins',
    exported: false,
    why: 'Internal lock',
    eraseTeam: eraseTeamLock,
    // Its removal mark blocks new sign-ins, so it stays while the account can still sign in.
    eraseAccount: async (userId) => {
      if (await identityGone(userId))
        await collection('mexerica_composio_members').deleteOne({ _id: userId })
    },
  },
  {
    collection: 'mexerica_composio_action_log',
    holds: `What each Bot did through a ${PLUGINS_BRAND_NAME} connection`,
    exported: false,
    why: 'Audit record of the source server',
    eraseTeam: (teamId) =>
      collection('mexerica_composio_action_log').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) =>
      collection('mexerica_composio_action_log').deleteMany({ ownerUserId: userId }),
    expiresWithin: '180 days',
  },
  {
    collection: 'mexerica_composio_action_rate',
    holds: 'Per-minute counters of Bot actions',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: '2 minutes',
  },
  {
    collection: 'mexerica_webhook_deliveries',
    holds: 'Recent delivery IDs of signed incoming webhooks, to refuse a repeated event',
    exported: false,
    why: 'Replay protection state',
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_connection_policies',
    holds: 'Which Bot may use which connection, and for what',
    exported: false,
    why: 'Each rule names a connection, and connections are not migrated',
    reconnect: async (teamId, session) =>
      (await collection('mexerica_connection_policies').findOne(
        { teamId: sameTeam(teamId) },
        { session },
      ))
        ? [
            {
              category: 'mexerica:connection-permissions',
              reason:
                'What each Bot may do with each connection belongs to connections that are not migrated',
              nextAction:
                'After reconnecting, choose again in each Bot which connections it may use',
            },
          ]
        : [],
    eraseTeam: (teamId) =>
      collection('mexerica_connection_policies').deleteMany({ teamId: sameTeam(teamId) }),
    // A Bot's rules go with the Bot; the person's choice for all their Bots carries their id.
    eraseAccount: (userId) =>
      collection('mexerica_connection_policies').deleteMany({ botId: allBotsOf(userId) }),
  },
  {
    collection: 'mexerica_gmail_account_owners',
    holds: "A person's Gmail account list version, and which account each team used before",
    exported: false,
    why: 'Belongs to personal credentials',
    eraseTeam: (teamId) =>
      db()
        .collection<{ _id: string; legacy?: { teamId: string }[] }>('mexerica_gmail_account_owners')
        .updateMany(
          { 'legacy.teamId': sameTeam(teamId) },
          { $pull: { legacy: { teamId: sameTeam(teamId) } } },
        ),
    eraseAccount: (userId) =>
      collection('mexerica_gmail_account_owners').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_gmail_policy_migrations',
    holds: 'Marks that a Bot’s Gmail rules were moved to the general rules',
    exported: false,
    why: 'Internal upgrade marker',
    eraseTeam: (teamId) =>
      collection('mexerica_gmail_policy_migrations').deleteMany({
        _id: teamPrefix(`${teamId}:`),
      }),
  },
  {
    collection: 'mexerica_ai_gateway_usage',
    holds: 'Usage of the included AI models, per person and team',
    exported: false,
    why: 'Usage record of the source server',
    eraseTeam: (teamId) =>
      collection('mexerica_ai_gateway_usage').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_ai_gateway_usage').deleteMany({ userId }),
  },
  {
    collection: 'mexerica_ai_gateway_counters',
    holds:
      'Daily counters of the included AI models: requests and tokens per person, spend per server',
    exported: false,
    why: 'Rate limit state',
    expiresWithin: '2 days',
  },
  {
    collection: 'mexerica_ai_access',
    holds: "Each person's right to the included AI models, and what granted it",
    exported: false,
    why: 'A right of the account, not of the team',
    eraseAccount: (userId) => collection('mexerica_ai_access').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_reaction_preferences',
    holds: "Each person's choice for the bot's reactions and emoji",
    exported: false,
    why: 'A preference of the account, not of the team',
    eraseAccount: (userId) =>
      collection('mexerica_reaction_preferences').deleteOne({ _id: userId }),
  },
  {
    collection: 'mexerica_composio_setup_requests',
    holds: `Which ${PLUGINS_BRAND_NAME} services a member asked an admin to set up`,
    exported: false,
    why: 'A request for this server, about services set up on it',
    eraseTeam: (teamId) =>
      collection('mexerica_composio_setup_requests').deleteMany({ teamId: sameTeam(teamId) }),
    eraseAccount: (userId) => collection('mexerica_composio_setup_requests').deleteMany({ userId }),
  },
  ...COMPOSIO_SERVER_DATA,
  ...MODEL_CATALOG_DATA,
  ...VOICE_TEAM_DATA,
  ...RESEARCH_TEAM_DATA,
  ...OUTSIDE_CHECK_DATA,
  ...IMAGES_TEAM_DATA,
  ...X_BOT_TEAM_DATA,
  ...WHATSAPP_TEAM_DATA,
  ...WORKFLOWS_TEAM_DATA,
  ...COMPUTER_ACCESS_TEAM_DATA,
  ...MEMORY_DATA,
  ...FEATURE_TEAM_DATA,
  ...DEVICE_APPS_TEAM_DATA,
  ...GOOGLE_LINK_TEAM_DATA,
  ...ADMIN_DATA,
  ...CLOUD_AGENT_DATA,
  ...VAULT_ENTRIES_TEAM_DATA,
  ...SEARCH_TEAM_DATA,
  ...REWIND_TEAM_DATA,
  ...MCP_EXTRAS_DATA,
  {
    collection: 'mexerica_data_erasures',
    holds: 'Which deleted team or account already had this data erased, and when',
    exported: false,
    why: 'Record of the source server',
    keptBecause: 'It is the proof of the erasure, and holds only an internal id and a date',
  },
]

/** The checklist lines Mexerica adds to a team ZIP, after the ones the ZIP already has. */
export async function writeMexericaReconnect(
  teamId: string,
  session: ClientSession,
  exclusions: Exclusion[],
) {
  for (const entry of MEXERICA_TEAM_DATA)
    if (entry.reconnect) exclusions.push(...(await entry.reconnect(teamId, session)))
}
