// What the copy, the restore and the re-entry need from outside. The owner of the team's link to
// a computer, the storage, the catalog and the keys answer these; nothing here talks to them
// directly and nothing is wired yet.
import type { Readable } from 'node:stream'

/** One install of one computer. */
export type Binding = { machineId: string; generation: number }

/** Kept outside the computer and outside the storage, so neither can vouch for its own copy. */
export type CatalogEntry = {
  artifactId: string
  teamId: string
  source: Binding
  imageVersion: string
  sha256: string
  bytes: number
  createdAt: Date
}

export type RestoreRecord = {
  restoreId: string
  teamId: string
  artifactId: string
  from: Binding
  target: Binding
  /** `fenced`: the old install is confirmed stopped. `ready`: files and new identity are in place. */
  step: 'fenced' | 'restored' | 'ready'
}

export type RecoveryPorts = {
  /** Whether this person may take or restore this team's data. */
  mayRecover: (userId: string, teamId: string) => Promise<boolean>
  workspaceOf: (teamId: string) => Promise<string | null>
  currentBinding: (teamId: string) => Promise<Binding | null>
  /**
   * Blocks the install and confirms its processes stopped. A closed connection or a suspension is
   * not that confirmation. Asking again must answer the same.
   */
  fence: (teamId: string, old: Binding) => Promise<'stopped' | 'unconfirmed'>
  /** Proof from outside that this install was set aside, empty, for this team. */
  provenDestination: (teamId: string, target: Binding, destination: string) => Promise<boolean>
  /**
   * A new identity for the destination, which becomes the team's binding; every earlier
   * credential and session stops. The same restoreId must not issue a second one.
   */
  rotateIdentity: (teamId: string, target: Binding, restoreId: string) => Promise<void>
  /** One recovery of a team at a time. */
  withTeamLock: <T>(teamId: string, run: () => Promise<T>) => Promise<T>
  storage: {
    /** Stores nothing when the stream fails, and never replaces an existing key. */
    put: (key: string, data: Readable) => Promise<void>
    get: (key: string) => Promise<Readable>
  }
  catalog: {
    add: (entry: CatalogEntry) => Promise<void>
    /** Only within the team: another team's artifact is not found. */
    find: (teamId: string, artifactId: string) => Promise<CatalogEntry | null>
  }
  keys: {
    recipient: (teamId: string) => Promise<string>
    identity: (teamId: string) => Promise<string>
  }
  journal: {
    get: (teamId: string, restoreId: string) => Promise<RestoreRecord | null>
    save: (record: RestoreRecord) => Promise<void>
  }
}

export class RecoveryError extends Error {
  constructor(
    readonly code:
      | 'forbidden'
      | 'invalid_id'
      | 'stale_generation'
      | 'not_found'
      | 'old_generation_running'
      | 'recovery_busy'
      | 'destination_unproven'
      | 'destination_not_empty'
      | 'restore_conflict'
      | 'artifact_damaged'
      | 'not_clean',
  ) {
    super(code)
  }
}

export const sameBinding = (a: Binding | null, b: Binding) =>
  a?.machineId === b.machineId && a.generation === b.generation

/** Ids become storage keys and folder names, so nothing that could leave them. */
export function requireIds(...ids: string[]) {
  if (!ids.every((id) => /^[\w-]{1,64}$/.test(id))) throw new RecoveryError('invalid_id')
}

export const artifactKey = (teamId: string, artifactId: string) =>
  `teams/${teamId}/${artifactId}.tar.gz.age`
