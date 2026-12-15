// MEP-796: the files of a held send that did not run, back on this computer for its draft. The
// server kept them with the hold; they land in a folder of their own, never over a file the
// person has, and the composer attaches them as it attaches anything picked from disk.
import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, extname, join } from 'node:path'

import type { ComputerWaitDraft } from '../../src/mexerica/computer-wait/contract.ts'

const GROUP_ID = /^[a-f\d]{24}$/i
const SAFE_ID = /[^\w-]/g

/** A name for `fileName` that no earlier file of this draft took, never a path. */
export function freeName(taken: Set<string>, fileName: string) {
  const name = basename(fileName).replace(/^\.+/, '') || 'attachment'
  const stem = name.slice(0, name.length - extname(name).length)
  let candidate = name
  let n = 1

  while (taken.has(candidate.toLowerCase())) {
    n += 1
    candidate = `${stem} (${String(n)})${extname(name)}`
  }
  taken.add(candidate.toLowerCase())

  return candidate
}

/** The draft with local copies of its files; any that could not be fetched are counted. */
export async function withDraftFiles(
  draft: ComputerWaitDraft,
  teamId: string | undefined,
): Promise<ComputerWaitDraft> {
  const groups = (draft.attachments ?? []).filter((group) => GROUP_ID.test(group.groupId))
  const expected = (draft.attachments ?? []).reduce((sum, group) => sum + group.files.length, 0)

  if (!teamId || expected === 0) return draft
  const dir = join(
    tmpdir(),
    'mexerica-held-drafts',
    `${draft.sourceWaitId.replace(SAFE_ID, '')}-${String(Date.now())}`,
  )
  const taken = new Set<string>()
  const filePaths: string[] = []

  // Loaded only here: the transfer client pulls in the app's main-process modules.
  const { downloadTo, resolveDownloads } = await import('../fileTransfer/download')

  await fs.mkdir(dir, { recursive: true })
  for (const group of groups) {
    try {
      // Team-scoped: its sender uploaded it, so it resolves whatever conversation it was for.
      const resolved = await resolveDownloads(teamId, undefined, group.groupId)

      for (const file of resolved.files) {
        if (!file.downloadUrl) continue
        const path = join(dir, freeName(taken, file.fileName))

        try {
          await downloadTo(file.downloadUrl, path)
          filePaths.push(path)
        } catch {
          // Counted as missing below; the rest still come back.
        }
      }
    } catch {
      // The whole group is missing (expired or withdrawn); counted below.
    }
  }

  return { ...draft, filePaths, missingFiles: Math.max(0, expected - filePaths.length) }
}
