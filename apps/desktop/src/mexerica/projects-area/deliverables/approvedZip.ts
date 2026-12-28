import { ZIP_LIMITS, buildDeliverablesZip } from './exportZip.ts'
import { listApprovals, readVersion } from './history.ts'

type Approved = Awaited<ReturnType<typeof listApprovals>>[number]

// A preview is just a list of receipts. Recheck each immutable revision and check
// the whole set again after assembly, before giving any bytes to the save dialog.
export async function approvedZip(
  teamId: string,
  projectId: string,
  picked: Approved[],
  active: () => boolean,
) {
  if (!picked.length || picked.length > ZIP_LIMITS.maxItems || !active()) return null
  const entries = []

  for (const [i, row] of picked.entries()) {
    const v = await readVersion(teamId, projectId, row.deliverableId, row.revision)

    if (
      !active() ||
      v.link ||
      v.approval?.id !== row.approval.id ||
      v.revision !== row.revision ||
      v.content === undefined
    )
      return null
    entries.push({
      title: `${String(i + 1).padStart(2, '0')} · v${String(v.revision)} · ${v.title}`,
      folder: v.folder,
      content: v.content,
      verbatim: true,
      link: null,
    })
  }
  const built = buildDeliverablesZip(entries)

  if (!built.ok) return built
  const receipts = await listApprovals(teamId, projectId)

  return active() &&
    picked.every((row) =>
      receipts.some(
        (v) =>
          v.deliverableId === row.deliverableId &&
          v.revision === row.revision &&
          v.approval.id === row.approval.id,
      ),
    )
    ? built
    : null
}
