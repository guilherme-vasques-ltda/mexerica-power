// What the Maintenance Bot's analysis of a Mac's disk answers. Areas are named by a fixed id, never
// by a path, a file or a project, so nothing about what the person keeps leaves their computer.

export const DISK_AREAS = {
  xcodeBuilds: 'build',
  xcodeDevices: 'build',
  goBuilds: 'build',
  npm: 'packages',
  pnpm: 'packages',
  yarn: 'packages',
  bun: 'packages',
  pip: 'packages',
  cargo: 'packages',
  gradle: 'packages',
  maven: 'packages',
  goModules: 'packages',
  cocoapods: 'packages',
  homebrew: 'packages',
  playwright: 'packages',
  otherCaches: 'apps',
  downloads: 'personal',
  xcodeArchives: 'work',
  capyWorktrees: 'work',
  capyWork: 'work',
  capy: 'work',
  codexChats: 'work',
  codexWorktrees: 'work',
  codex: 'work',
  claudeChats: 'work',
  claudeWorktrees: 'work',
  claude: 'work',
  cursorChats: 'work',
  cursorWorktrees: 'work',
  cursor: 'work',
  devinChats: 'work',
  devin: 'work',
  simulators: 'machines',
  androidEmulators: 'machines',
  podman: 'machines',
  claudeMachine: 'machines',
  linuxMachines: 'machines',
  ollama: 'models',
  huggingface: 'models',
} as const

export type DiskAreaId = keyof typeof DISK_AREAS
export type DiskAreaGroup = (typeof DISK_AREAS)[DiskAreaId]

/** `again`: it can be downloaded or built again and is idle. `recent`: it could, but it is in use. */
export type DiskVerdict = 'again' | 'recent' | 'ask'

/** The chats or the project folders inside an area, only as counts. */
export type DiskParts = {
  total: number
  /** Without a change for more than 5 days. */
  idle: number
  /** Project folders only: with changes, commits or stashes that no remote has. */
  unsent?: number
  /** Project folders only: with nothing kept in Git, so it may exist only here. */
  outside?: number
  /** Project folders only: in Git, which could not tell. */
  unsure?: number
}

export type DiskItem = {
  id: DiskAreaId
  verdict: DiskVerdict
  /** The most that removing it could give back; blocks shared with other files are left out. */
  bytes: number
  /** Whole days since anything in it changed. */
  idleDays: number
  /** It is still being measured or part of it could not be read, so there may be more. */
  partial: boolean
  /** Known once the area is measured to the end. */
  parts?: DiskParts
}

/** Shown only by the app on the computer that was measured. It never goes to the server. */
export type UnsentFolders = Partial<Record<DiskAreaId, string[]>>

export type DiskReport = {
  /** Names one analysis while it runs, so the next request goes on with it. */
  scan: number
  /** How many of the known places are measured; it ends when both are the same. */
  measured: number
  places: number
  freeBytes: number
  totalBytes: number
  items: DiskItem[]
  /** Areas macOS did not let the app read. */
  unread: DiskAreaId[]
}

export const isMeasured = (report: DiskReport) => report.measured >= report.places
