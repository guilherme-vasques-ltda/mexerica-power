// A collection that names a conversation or a Bot either goes with a deleted Bot or is written here
// with why it stays (MEP-1606). A new one fails this until somebody decides.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

import { collectionsNamingOne } from './collections-test-support'
import { BY_BOT, BY_SESSION } from './rows'

/** Not in the two lists, but the deletion takes them, or the Bot's part of them, in a step of its own. */
const OWN_STEP = [
  'agent_bot_imports',
  'agent_conversations',
  'agent_journal',
  'agent_triggers',
  'cli_tokens',
  'memory_runtime_attributions',
  'memory_runtime_turns',
  'mexerica_bot_sections',
  'mexerica_calendly_connections',
  'mexerica_external_bot_bridge',
  'mexerica_image_choices',
  'mexerica_image_usage',
  'mexerica_method_proposals',
  'mexerica_official_mcp_connections',
  'mexerica_otto_connections',
  'mexerica_plugin_instances',
  'mexerica_private_rooms',
  'mexerica_session_recents',
  'mexerica_storage_files',
  'mexerica_todoist_connections',
  'mexerica_whatsapp_contacts',
  'mexerica_whatsapp_drafts',
  'mexerica_whatsapp_inboxes',
  'mexerica_whatsapp_messages',
]

const STAYS: Record<string, string[]> = {
  'the Vault sweep first asks the computer to remove the open file, then removes the row (MEP-3002)':
    ['mexerica_vault_openings'],
  'channelId is a Slack channel, not a Mexerica conversation': [
    'mexerica_inbox_slack_sweeps',
    'mexerica_inbox_slack_threads',
  ],
  'the id is of something else: a sign-in, an outside chat, a card or an outside bot': [
    'agent_devices',
    'cost_panel_alerts',
    'discord_channel_mappings',
    'lark_agent_events',
    'lark_chat_mappings',
    'mexerica_gestao_confirmations',
    'mexerica_google_links',
    'mexerica_sign_in_events',
    'mexerica_vault_proofs',
    'mexerica_vault_restarts',
    'team_byos_bindings',
    'telegram_bots',
    'telegram_chats',
    'users',
    'vault_devices',
  ],
  'the id is of one of the person’s own tasks, not of a conversation': [
    'mexerica_personal_tasks_v1',
  ],
  'it is the team’s or the person’s own work, which only says where it came from': [
    'agent_team_memories',
    'agent_team_memory_proposals',
    'boards',
    'designs',
    'mexerica_deliverable_comments',
    'mexerica_deliverable_corrections',
    'mexerica_deliverable_versions',
    'mexerica_memory_methods',
    'mexerica_project_deliverables',
    'mexerica_skill_approvals',
    'mexerica_support_tickets',
    'mexerica_workflow_runs',
    'mexerica_workflows',
    'mexerica_x_bot_acks',
    'plans',
    'skill_events',
  ],
  'it is a choice or permission of the person that only lists the id of a Bot': [
    'mexerica_composio_connection_pending',
    'mexerica_external_mcp_connections',
    'mexerica_external_mcp_keys',
    'mexerica_research_choices',
    'mexerica_voice_audio_tools',
    'push_devices',
    'teams',
  ],
  'it is the person’s own record with the Berga, about Jobs, which stay': [
    'mexerica_berga_autopilot_rules',
    'mexerica_berga_director',
    'mexerica_berga_director_log',
    'mexerica_berga_proposals',
    'mexerica_berga_requests',
    'mexerica_berga_route_receipts',
  ],
  'it counts use or cost, or is an audit trail, without what was said': [
    'agent_device_exec_audit',
    'agent_journal_seal',
    'agent_token_usage',
    'database_query_audits',
    'mexerica_channel_router_usage',
    'mexerica_composio_action_log',
    'mexerica_mcp_call_audit',
    'mexerica_meeting_bots',
    'mexerica_research_turns',
    'mexerica_research_usage',
    'mexerica_usage_events',
    'mexerica_voice_audio_usage',
  ],
  'it leaves by its own path soon after: an expiry, or the sweep of notebooks without a conversation':
    [
      'file_transfer_groups',
      'mexerica_notebook_entries',
      'mexerica_official_mcp_pending',
      'mexerica_owed_wakes',
      'mexerica_todoist_pending',
      'team_webhook_deliveries',
    ],
  'what came from a conversation hides the moment it goes, and leaves with the next update': [
    'mexerica_project_wiki_versions',
    'mexerica_project_wikis',
  ],
  'it is what remembers that the Bot was deleted': ['mexerica_bot_deletions'],
  'it is the receipt of a team brought from another server': ['team_migration_receipts'],
}

/** One may name both, and is then emptied by either. */
const listed = new Set([...Object.keys(BY_SESSION), ...Object.keys(BY_BOT)])
const goes = [...listed, ...OWN_STEP]
const decided = [...goes, ...Object.values(STAYS).flat()]
const undecided = (root: string) =>
  [...collectionsNamingOne(root)].filter(([name]) => !decided.includes(name))

test('every collection that names a conversation or a Bot goes with it or says why it stays', () => {
  const root = join(import.meta.dir, '../..')
  const naming = collectionsNamingOne(root)

  // Left out? Add it to BY_SESSION or BY_BOT in rows.ts, or to STAYS above with the reason.
  expect([...naming].filter(([name]) => !decided.includes(name))).toEqual([])
  expect(decided.filter((name, index) => decided.indexOf(name) !== index)).toEqual([])
  // Nothing is decided here about a collection that is gone or no longer names one.
  expect([...OWN_STEP, ...Object.values(STAYS).flat()].filter((name) => !naming.has(name))).toEqual(
    [],
  )
}, 60_000)

test('a new one is found however it names the conversation', () => {
  const root = mkdtempSync(join(tmpdir(), 'collections-'))

  try {
    writeFileSync(
      join(root, 'names.ts'),
      `export const NOTES = 'new_by_constant'
       export const FIRST = 'new_by_two_constants'
       export type Owner = { place: { sessionId: string } }`,
    )
    writeFileSync(
      join(root, 'store.ts'),
      `import { FIRST, NOTES, type Owner } from './names'
       type Note = Owner & { text: string }
       const SECOND = FIRST
       type Kept = {
         /** The Bot's conversation id. */
         _id: string
       }
       const schema = z.object({ botId: z.string() })
       type Parsed = z.infer<typeof schema>
       type Person = { _id: string; userId: string }
       type Without = Omit<{ botId: string; text: string }, 'botId'>
       export const notes = () => db().collection<Note>(NOTES)
       export const twice = () => db().collection<Note>(SECOND)
       export const kept = () => db().collection<Kept>('new_by_id')
       export const parsed = () => db().collection<Parsed>('new_by_schema')
       export const told = (): Collection<Note> => db().collection('new_by_return')
       export const loose = () => db().collection('new_without_type')
       export const people = () => db().collection<Person>('of_the_person')
       export const without = () => db().collection<Without>('without_the_bot')`,
    )
    expect(new Map(undecided(root))).toEqual(
      new Map([
        ['new_by_constant', ['sessionId']],
        ['new_by_two_constants', ['sessionId']],
        ['new_by_id', ['_id']],
        ['new_by_schema', ['botId']],
        ['new_by_return', ['sessionId']],
        ['new_without_type', ['untyped']],
      ]),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
