// Everything usage data may carry, and the only description of it. The sender drops whatever is
// not here (electron/mexerica/usage-data), and "See everything that is sent" draws this same
// list, so the two cannot disagree. Add a field here or it never leaves; the types then ask for
// its sentence in src/mexerica/usage-data/words.ts.

/** A field is a number, a yes or no, or one word of a fixed list. Never free text. */
type Field =
  | { kind: 'number'; max: number }
  | { kind: 'yesNo' }
  /** Anything outside the list is sent as `other`. */
  | { kind: 'oneOf'; values: readonly string[] }

const SCREENS = [
  'agent',
  'home',
  'inbox',
  'projects',
  'drive',
  'files',
  'documents',
  'wiki',
  'plans',
  'schedule',
  'triggers',
  'personalTasks',
  'integrations',
  'plugins',
  'members',
  'accounts',
  'archived-chats',
  'repository',
  'artifact',
  'designs',
  'architecture',
  'dashboards',
  'observability',
  'monitoring',
  'audit',
  'browser',
  'terminal',
  'desktop',
  'mobile-simulator',
  'turn-changes',
  'new-tab',
] as const

const ERROR_SOURCES = [
  'agent_client_tool',
  'agent_notification',
  'agent_stream',
  'alert_dialog',
  'api',
  'clipboard',
  'ecs_loader',
  'grafana',
  'k8s_watch',
  'pod_terminal',
  'polled_list',
  'port_forward',
  'resource_list',
  'resource_load',
  'ssh_terminal',
  'toast',
  'visible_error',
  'webview',
] as const

const CRASH_KINDS = [
  'app_bootstrap_failed',
  'auto_updater_error',
  'panel_render_error',
  'react_render_error',
  'uncaught_exception',
  'unhandled_rejection',
  'window_error',
] as const

const ERROR_TYPES = [
  'Error',
  'TypeError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'URIError',
  'AggregateError',
  'AbortError',
  'TimeoutError',
  'NetworkError',
  'ChunkLoadError',
] as const

export const USAGE_EVENTS = {
  app_used_today: {
    first_this_month: { kind: 'yesNo' },
  },
  app_quit: { minutes: { kind: 'number', max: 100_000 } },
  screen_opened: { screen: { kind: 'oneOf', values: SCREENS } },
  agent_chat_started: {},
  agent_message_sent: { file_count: { kind: 'number', max: 1000 } },
  task_ended: {
    finished: { kind: 'yesNo' },
    seconds: { kind: 'number', max: 1_000_000 },
  },
  chat_switch: { ms: { kind: 'number', max: 600_000 } },
  search_opened: { source: { kind: 'oneOf', values: ['button', 'shortcut'] } },
  update_downloaded: {},
  update_install_failed: {},
  renderer_error: { source: { kind: 'oneOf', values: ERROR_SOURCES } },
  app_error: {
    kind: { kind: 'oneOf', values: CRASH_KINDS },
    type: { kind: 'oneOf', values: ERROR_TYPES },
  },
} as const satisfies Record<string, Record<string, Field>>

/** What goes along with every event. `opening` is a random number, new each time the app opens
 *  and never saved; `timestamp` has only the hour. `electron/mexerica/usage-data/sender.ts` fills these. */
export const USAGE_WITH_EVERY_EVENT = [
  'version',
  'platform',
  'arch',
  'timestamp',
  'opening',
] as const

export type UsageEventName = keyof typeof USAGE_EVENTS
export type UsageProps = Record<string, number | boolean | string>

export const isUsageEvent = (name: unknown): name is UsageEventName =>
  typeof name === 'string' && Object.hasOwn(USAGE_EVENTS, name)

/** The listed fields of `props`, each checked against the list; everything else stays here. */
export function usageProps(name: UsageEventName, props: Record<string, unknown> = {}): UsageProps {
  const out: UsageProps = {}

  for (const [key, field] of Object.entries<Field>(USAGE_EVENTS[name])) {
    const value = props[key]

    if (field.kind === 'number' && typeof value === 'number' && Number.isFinite(value))
      out[key] = Math.round(Math.min(Math.max(value, 0), field.max))
    else if (field.kind === 'yesNo' && typeof value === 'boolean') out[key] = value
    else if (field.kind === 'oneOf' && typeof value === 'string')
      out[key] = field.values.includes(value) ? value : 'other'
  }

  return out
}

export type UsageDataState = {
  /** This build has somewhere to send usage data to, and the server is Mexerica's own. */
  available: boolean
  send: boolean
  /** The server that receives it. */
  host: string
}

export type UsageDataWindowApi = {
  usageDataState(): Promise<UsageDataState>
  usageDataSet(send: boolean): Promise<UsageDataState>
  /** True once per account on this computer, when it is time to ask. Answering true counts as asked. */
  usageDataAsk(): Promise<boolean>
  usageDataCapture(name: UsageEventName, props?: Record<string, unknown>): void
}
