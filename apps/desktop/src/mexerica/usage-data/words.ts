import { t } from '../../i18n'

import type { USAGE_EVENTS, USAGE_WITH_EVERY_EVENT } from '../../../shared/mexerica/usage-data'

type Events = typeof USAGE_EVENTS

type FieldWords<Field> = Field extends { values: readonly (infer Value extends string)[] }
  ? { says: string; values: Record<Value | 'other', string> }
  : { says: string }

/** Words for every event, field and code the sender lets out: a missing one does not compile. */
type Words = {
  [Name in keyof Events]: {
    says: string
    fields: { [Key in keyof Events[Name]]: FieldWords<Events[Name][Key]> }
  }
}

type Codes<Name extends keyof Events, Key extends keyof Events[Name]> = Extract<
  FieldWords<Events[Name][Key]>,
  { values: unknown }
>['values']

const screens = (): Codes<'screen_opened', 'screen'> => ({
  agent: t('Bots'),
  home: t('Stats'),
  inbox: t('Inbox'),
  projects: t('Projects'),
  drive: t('Drive'),
  files: t('Files'),
  documents: t('Documents'),
  wiki: t('Wiki'),
  plans: t('Plans'),
  schedule: t('Automation calendar'),
  triggers: t('Inbox'),
  personalTasks: t('My tasks'),
  integrations: t('Connectors'),
  plugins: t('Plugins'),
  members: t('Members'),
  accounts: t('Connectors'),
  'archived-chats': t('Archive'),
  repository: t('Repository'),
  artifact: t('Artifacts'),
  designs: t('Designs'),
  architecture: t('Architecture'),
  dashboards: t('Custom boards'),
  observability: t('Monitoring'),
  monitoring: t('Monitoring'),
  audit: t('Audit log'),
  browser: t('Browser'),
  terminal: t('Terminal'),
  desktop: t('Desktop'),
  'mobile-simulator': t('Mobile simulator'),
  'turn-changes': t('Changes'),
  'new-tab': t('New tab'),
  other: t('Other'),
})

const errorSources = (): Codes<'renderer_error', 'source'> => ({
  agent_client_tool: t('Bot actions on this computer'),
  agent_notification: t('Notifications'),
  agent_stream: t('Conversation'),
  alert_dialog: t('Confirmation boxes'),
  api: t('Connection to the server'),
  clipboard: t('Copying'),
  ecs_loader: t('Cloud services'),
  grafana: t('Monitoring'),
  k8s_watch: t('Cloud services'),
  pod_terminal: t('Terminal'),
  polled_list: t('Lists'),
  port_forward: t('Cloud services'),
  resource_list: t('Cloud services'),
  resource_load: t('Images'),
  ssh_terminal: t('Terminal'),
  toast: t('Short notices'),
  visible_error: t('Error on the screen'),
  webview: t('Pages inside the app'),
  other: t('Other'),
})

const crashKinds = (): Codes<'app_error', 'kind'> => ({
  app_bootstrap_failed: t('While the app was opening'),
  auto_updater_error: t('While updating'),
  panel_render_error: t('While showing a screen'),
  react_render_error: t('While showing a screen'),
  uncaught_exception: t('In the background'),
  unhandled_rejection: t('In the background'),
  window_error: t('In the window'),
  other: t('Other'),
})

const errorTypes = (): Codes<'app_error', 'type'> => ({
  Error: t('General error'),
  TypeError: t('Fault in the app code'),
  RangeError: t('Fault in the app code'),
  ReferenceError: t('Fault in the app code'),
  SyntaxError: t('Fault in the app code'),
  URIError: t('Fault in the app code'),
  AggregateError: t('General error'),
  AbortError: t('Interrupted'),
  TimeoutError: t('Took too long'),
  NetworkError: t('Connection'),
  ChunkLoadError: t('Could not open a screen'),
  other: t('Other'),
})

export const eventWords = (): Words => ({
  app_used_today: {
    says: t('The app was used today'),
    fields: { first_this_month: { says: t('If it is the first day of use this month') } },
  },
  app_quit: {
    says: t('The app was closed'),
    fields: { minutes: { says: t('Minutes it stayed open') } },
  },
  screen_opened: {
    says: t('A screen was opened'),
    fields: { screen: { says: t('Which one'), values: screens() } },
  },
  agent_chat_started: { says: t('A conversation was started'), fields: {} },
  agent_message_sent: {
    says: t('A message was sent to a Bot'),
    fields: { file_count: { says: t('How many files went with it') } },
  },
  task_ended: {
    says: t('A Bot ended a job'),
    fields: {
      finished: { says: t('If it finished the job') },
      seconds: { says: t('Seconds it took') },
    },
  },
  chat_switch: {
    says: t('A conversation was shown'),
    fields: { ms: { says: t('Milliseconds until it appeared') } },
  },
  search_opened: {
    says: t('Search was opened'),
    fields: {
      source: {
        says: t('Button or shortcut'),
        values: { button: t('Button'), shortcut: t('Shortcut'), other: t('Other') },
      },
    },
  },
  update_downloaded: { says: t('An update was downloaded'), fields: {} },
  update_install_failed: { says: t('An update could not be installed'), fields: {} },
  renderer_error: {
    says: t('An error message appeared'),
    fields: { source: { says: t('Part of the app'), values: errorSources() } },
  },
  app_error: {
    says: t('Something in the app broke'),
    fields: {
      kind: { says: t('Where it broke'), values: crashKinds() },
      type: { says: t('Type of error'), values: errorTypes() },
    },
  },
})

export const alongWords = (): Record<(typeof USAGE_WITH_EVERY_EVENT)[number], string> => ({
  version: t('App version'),
  platform: t('System: Mac, Windows or Linux'),
  arch: t('Type of processor'),
  timestamp: t('Date and hour, without the minutes'),
  opening: t('A random number created each time the app opens and never saved'),
})
