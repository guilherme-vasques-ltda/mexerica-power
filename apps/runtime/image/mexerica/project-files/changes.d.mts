export type Warning = 'runs' | 'hidden'
export type Staged = {
  key: string
  kind: 'new' | 'changed'
  before: string | null
  after: string | null
  original: string | null
  shown: string | null
  stale: boolean
  warnings: Warning[]
  ticked: boolean
}
type Folders = { staging: string; saved: string; base: string }

export function warningsOf(key: string, before: string | null, after: string | null): Warning[]
export function stagedChanges(folders: Folders): Staged[]
export function saveStaged(
  folders: Folders,
  chosen: { key: string; shown: string | null; original: string | null }[],
): { saved: string[]; dropped: string[] }
export function readOrigins(saved: string): Record<string, unknown>
export function writeOrigins(saved: string, origins: Record<string, unknown>): void
