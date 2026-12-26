// A local preview contains no file bytes or account credentials.
export type MigrationSource = {
  application: 'mexerica-migration'
  origin: 'openbot' | 'grok-bot'
  exportedAt?: string
}

export type MigrationSchedule = {
  key: string
  name: string
  prompt: string
  requestedEnabled: boolean
  timeZone: string
  schedule: { kind: 'cron'; expression: string }
}
export type MigrationSetup = {
  key: string
  name: string
  instructions: string
  memories: string[]
  schedules: MigrationSchedule[]
  manualTasks: { name: string; prompt: string; reason: string }[]
}

export type MigrationBot = MigrationSetup & {
  avatar?: string
  skills: { key: string; directory: string }[]
  files: { path: string; destination: string }[]
  modelHint?: string
}

export type MigrationChat = MigrationSetup & { members: string[]; lead?: string }
export type MigrationManifest = {
  format: 'nuphos-bot-bundle'
  version: 1
  source: MigrationSource
  bots: MigrationBot[]
  chats: MigrationChat[]
  connections: string[]
}
export type MigrationNote = {
  kind:
    | 'history'
    | 'memory'
    | 'skill'
    | 'file'
    | 'routine'
    | 'group'
    | 'instructions'
    | 'settings'
    | 'avatar'
    | 'bot'
  name: string
  count: number
}
export type MigrationPreview = {
  id: string
  manifest: MigrationManifest
  notes: MigrationNote[]
}
export type MigrationPick = {
  bots: {
    key: string
    memories: number[]
    skills: string[]
    files: string[]
    schedules: string[]
  }[]
  chats: { key: string; schedules: string[] }[]
}

export type MigrationFailure = { error: 'invalid' | 'unsupported' | 'limit' | 'disabled' }
