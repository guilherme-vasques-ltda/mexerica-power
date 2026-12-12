import { applyEdit } from './sections.ts'

import type { BotSection, BotSectionsEdit, BotSectionsSnapshot } from './sections.ts'

export type SaveOutcome =
  /** Saved: the server's list from now on. */
  | { saved: true; snapshot: BotSectionsSnapshot }
  /** Not saved: show this list (the one before the change, or the server's latest) and say so. */
  | { saved: false; snapshot: BotSectionsSnapshot; conflict: boolean }

/** The server answered that another device saved first, with its list when it carried one. */
export class SectionsConflict extends Error {
  readonly current?: BotSectionsSnapshot

  constructor(current?: BotSectionsSnapshot) {
    super('Sections changed on another device')
    this.name = 'SectionsConflict'
    this.current = current
  }
}

export type SectionsIo = {
  put: (expectedRevision: number, sections: BotSection[]) => Promise<BotSectionsSnapshot>
  get: () => Promise<BotSectionsSnapshot>
}

/**
 * Saves a change with the revision it was made on; when another device saved first, once more
 * over what it saved; and gives back the list to show when it still cannot be saved.
 */
export async function saveEdit(
  edit: BotSectionsEdit,
  before: BotSectionsSnapshot,
  io: SectionsIo,
): Promise<SaveOutcome> {
  try {
    return {
      saved: true,
      snapshot: await io.put(before.revision, applyEdit(before.sections, edit)),
    }
  } catch (error) {
    if (!(error instanceof SectionsConflict))
      return { saved: false, snapshot: before, conflict: false }
    const latest = error.current ?? (await io.get().catch(() => {}))

    if (!latest) return { saved: false, snapshot: before, conflict: true }
    try {
      return {
        saved: true,
        snapshot: await io.put(latest.revision, applyEdit(latest.sections, edit)),
      }
    } catch {
      return {
        saved: false,
        snapshot: (await io.get().catch(() => {})) ?? latest,
        conflict: true,
      }
    }
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function parseSection(value: unknown): BotSection | null {
  if (!isRecord(value)) return null
  const { id, name, collapsed, sessionIds } = value

  if (typeof id !== 'string' || typeof name !== 'string' || typeof collapsed !== 'boolean')
    return null
  if (!Array.isArray(sessionIds) || sessionIds.some((entry) => typeof entry !== 'string'))
    return null

  return { id, name, collapsed, sessionIds: sessionIds as string[] }
}

/** What the server sent, or null when it is not the shape the contract names. */
export function parseSnapshot(value: unknown): BotSectionsSnapshot | null {
  if (!isRecord(value) || !Array.isArray(value.sections)) return null
  const { revision, updatedAt } = value
  const sections = value.sections.map(parseSection)

  if (!Number.isSafeInteger(revision) || (revision as number) < 0) return null
  if (sections.includes(null)) return null

  return {
    sections: sections as BotSection[],
    revision: revision as number,
    updatedAt: typeof updatedAt === 'string' ? updatedAt : null,
  }
}
