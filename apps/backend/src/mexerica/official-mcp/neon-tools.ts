import { readUniqueMcpMessages } from '../connection-policy-mcp'

import type { ConnectionEffect } from '../connection-policy'

const words = (text: string) => text.trim().split(/\s+/u)

/** What Neon itself serves on a reading connection. */
const READS = words(`
  compare_database_schema describe_branch describe_project describe_table_schema get_ai_gateway
  get_auth get_auth_oauth_client get_auth_oauth_server get_branch get_data_api get_database_tables
  get_default_branch get_doc get_function get_neon_auth_config get_operation get_postgres_database
  get_postgres_endpoint get_postgres_role get_realtime get_snapshot_schedule get_storage get_trigger
  inspect_database list_auth_oauth_clients list_auth_trusted_domains list_branch_computes
  list_branches list_credentials list_functions list_functions_custom_domains list_incidents
  list_log_field_values list_log_fields list_operations list_postgres_databases
  list_postgres_endpoints list_postgres_roles list_project_members list_project_permissions
  list_slow_queries list_snapshots list_storage_buckets list_storage_objects list_triggers query_logs
  query_loki_logs search_api search_docs`)
/** Reads Neon keeps from a reading connection for the secrets they may carry, asked for without them. */
const HIDDEN_SECRETS = ['list_auth_oauth_providers']
/** Reads that hand over a password, which are nothing without it. */
const SECRETS = ['get_connection_string', 'get_realtime_secret']
/** These create something and answer with its password. */
const CREATES_SECRET = ['create_auth_oauth_client', 'create_credential', 'create_postgres_role']
const SQL = ['run_sql', 'explain_sql_statement']
const CREATES = words(`
  add_auth_oauth_provider add_auth_trusted_domain create_auth_user
  create_branch create_postgres_database create_postgres_endpoint create_snapshot create_storage_bucket create_trigger prepare_database_migration
  prepare_query_tuning provision_neon_auth provision_neon_data_api recover_project
  register_functions_custom_domain send_auth_test_email send_feedback start_postgres_endpoint`)
/** What Neon marks as destructive: these replace, stop or reset something. */
const CHANGES = words(`
  complete_database_migration complete_query_tuning deploy_function enable_realtime
  finalize_branch_restore presign_storage_object reset_from_parent reset_postgres_role_password
  restart_postgres_endpoint restore_snapshot rotate_auth_oauth_client_secret rotate_credential
  rotate_realtime_secret run_sql_transaction set_default_branch set_snapshot_schedule
  suspend_postgres_endpoint update_auth_allow_localhost update_auth_config
  update_auth_email_and_password update_auth_email_provider update_auth_logs_export
  update_auth_oauth_client update_auth_oauth_provider update_auth_oauth_server
  update_auth_plugins_magic_link update_auth_plugins_organization update_auth_plugins_phone_number
  update_auth_user_role update_auth_webhooks update_branch update_data_api update_function
  update_postgres_database update_postgres_endpoint update_project update_snapshot update_trigger`)
/** What Neon marks as destructive: these remove something. */
const DELETES = words(`
  delete_auth_oauth_client delete_auth_oauth_provider delete_auth_trusted_domain delete_auth_user
  delete_branch delete_data_api delete_function delete_functions_custom_domain
  delete_postgres_database delete_postgres_endpoint delete_postgres_role delete_snapshot
  delete_storage_bucket delete_storage_object delete_storage_objects_by_prefix delete_trigger
  disable_auth disable_realtime revoke_credential`)

export type NeonPlan = {
  effects: ConnectionEffect[]
  /** Asked on a card before it is sent, even with Full Access: it changes things, or shows a password. */
  card?: 'change' | 'secret'
  /** Neon tightens a signed-in connection to these on this request, and never loosens it. */
  narrowed: Record<string, string>
}

const READING: NeonPlan = { effects: ['read'], narrowed: { readonly: 'true' } }
const group = (names: string[], plan: NeonPlan) => names.map((name) => [name, plan] as const)

const PLANS = new Map<string, NeonPlan>([
  ...group(READS, READING),
  ...group(HIDDEN_SECRETS, { effects: ['read'], narrowed: { secrets: 'none' } }),
  ...group(SECRETS, { effects: ['read'], card: 'secret', narrowed: {} }),
  ...group(SQL, { effects: ['create', 'edit', 'delete'], card: 'change', narrowed: {} }),
  ...group(CREATES_SECRET, { effects: ['create'], card: 'secret', narrowed: {} }),
  ...group(CREATES, { effects: ['create'], narrowed: {} }),
  ...group(CHANGES, { effects: ['edit'], card: 'change', narrowed: {} }),
  ...group(DELETES, { effects: ['delete'], card: 'change', narrowed: {} }),
])

/** Every function classified here; one Neon adds later waits to be. */
export const NEON_TOOLS: ReadonlySet<string> = new Set(PLANS.keys())

const COMMENTS = /^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/u
const QUERY = /^(?:select|with|show|table|values|explain)\b/iu
const CHANGING = /\b(?:insert|update|delete|merge|into)\b/iu
/** A second statement could end the read-only transaction the first one runs in. */
const SEVERAL = /;\s*\S/u

/**
 * Whether a statement looks like it only reads. Neon then runs it in a READ ONLY transaction, so
 * one that would change something after all is refused there instead of running unasked.
 */
const isQuery = (sql: unknown) => {
  if (typeof sql !== 'string' || SEVERAL.test(sql)) return false
  const statement = sql.replace(COMMENTS, '')

  return QUERY.test(statement) && !CHANGING.test(statement)
}

/** How a call runs, or null for a function not classified here. */
export function neonPlan(name: string, args: Record<string, unknown>): NeonPlan | null {
  if (SQL.includes(name)) {
    const planOnly =
      name === 'explain_sql_statement' &&
      (args.analyze ?? false) === false &&
      !SEVERAL.test(String(args.sql))

    if (planOnly || isQuery(args.sql)) return READING
  }

  return PLANS.get(name) ?? null
}

/** What the one call in a body does, for the Bot's rule on this connection. */
export function neonEffects(body: Uint8Array | undefined): ConnectionEffect[] | null {
  const message = body && (readUniqueMcpMessages(body)?.messages[0] as { params?: unknown } | null)
  const params = message?.params as { name?: unknown; arguments?: unknown } | undefined

  if (typeof params?.name !== 'string') return null
  const args = params.arguments

  return (
    neonPlan(params.name, args && typeof args === 'object' ? (args as Record<string, unknown>) : {})
      ?.effects ?? null
  )
}
