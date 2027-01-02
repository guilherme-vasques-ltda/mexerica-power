// The Files source of ⌘K (MEP-1560). Main looks in the project folders of this computer and
// answers names inside them: where a folder is here never reaches the renderer or the server.
export type ProjectFileHit = {
  projectId: string
  project: string
  /** Inside the project's folder, with `/` on every system. */
  path: string
  /** The first line with the words, when the name does not have them. */
  line?: number
  text?: string
}

export type ProjectFilesFound = {
  hits: ProjectFileHit[]
  /** There were more than the search lists. */
  more: boolean
  /** Some files were left out: too many, too deep, unreadable or out of time. */
  partial: boolean
  /** Projects with no folder on this computer. */
  away: string[]
}

export type ProjectFilesOperation =
  | { kind: 'searchFiles'; query: string }
  /** Shows one file found in its folder, by the system's file manager. It never opens the file. */
  | { kind: 'revealFile'; projectId: string; path: string }
