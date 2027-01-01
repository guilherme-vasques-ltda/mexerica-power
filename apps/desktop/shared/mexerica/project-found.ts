// Folders the app found by itself for the repositories of a person's own project (MEP-2944).
export type FoundFolders = {
  /** Linked now. `also`: the other project of theirs that uses the same folder. */
  linked: { fullName: string; path: string; also?: string }[]
  /** More than one folder: the person says which. */
  choices: { fullName: string; folders: string[] }[]
}

export type FoundOperation =
  /** Looks for them as the person opens the project's conversation on this computer. */
  | { kind: 'findFolders'; projectId: string }
  | { kind: 'useFound'; projectId: string; fullName: string; path: string }
  /** None of them: it is not asked again. */
  | { kind: 'declineFound'; projectId: string; fullName: string }

const texts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

/** What main answered; anything malformed is dropped. */
export function parseFound(value: unknown): FoundFolders {
  const found = value as Partial<FoundFolders> | null

  return {
    linked: (Array.isArray(found?.linked) ? found.linked : []).filter(
      (item) => typeof item.fullName === 'string' && typeof item.path === 'string',
    ),
    choices: (Array.isArray(found?.choices) ? found.choices : []).filter(
      (item) => typeof item.fullName === 'string' && texts(item.folders),
    ),
  }
}
