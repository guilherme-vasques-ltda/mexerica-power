export type UpdaterState =
  | { kind: 'available'; version: string }
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'up-to-date' }
  | {
      kind: 'downloading'
      version: string
      transferred: number
      total: number
      bytesPerSecond: number
    }
  /** installerUrl: set when the last restart came back without this version. */
  | { kind: 'ready'; version: string; installerUrl: string | null }
  /** No longer offered, but Squirrel.Mac already has it: it goes in when the app quits. */
  | { kind: 'withdrawn'; version: string }
  /** installerUrl: set when the update feed was not signed with the release key. */
  | {
      kind: 'error'
      installerUrl?: string | null
      reason?: 'offline' | 'feed' | 'download' | 'install'
      detail?: string
    }
