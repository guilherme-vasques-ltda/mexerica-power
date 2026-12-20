// Reading the visible deliverables, packing them into a ZIP and saving it (MEP-1298).
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import { readDeliverable, saveDeliverablesZip } from './client'
import { ZIP_LIMITS, buildDeliverablesZip } from './exportZip'

import type { Deliverable, DeliverableSummary } from './contract'
import type { ZipDeliverable } from './exportZip'

type ReadEntry = { ok: true; item: Deliverable } | { ok: false; title: string }

const fail = (reason: string) => toast.error(t('Could not make the ZIP'), reason)

/** Reads each listed deliverable by id, builds the ZIP and saves it through the app dialog. */
export async function downloadDeliverablesZip({
  teamId,
  projectId,
  zipName,
  targets,
}: {
  teamId: string
  projectId: string
  zipName: string
  targets: DeliverableSummary[]
}): Promise<void> {
  try {
    if (targets.length > ZIP_LIMITS.maxItems) {
      fail(t('The ZIP can hold up to 200 deliverables.'))

      return
    }
    const read: ReadEntry[] = await Promise.all(
      targets.map(async (target) => {
        try {
          return { ok: true as const, item: await readDeliverable(teamId, projectId, target.id) }
        } catch {
          return { ok: false as const, title: target.title }
        }
      }),
    )
    const failed = read.find((entry): entry is { ok: false; title: string } => !entry.ok)

    if (failed) {
      fail(t('Could not read "{title}". The ZIP was not created.', { title: failed.title }))

      return
    }
    const items: ZipDeliverable[] = read.flatMap((entry) =>
      entry.ok
        ? [
            {
              folder: entry.item.folder,
              title: entry.item.title,
              kind: entry.item.kind,
              content: entry.item.content,
              link: entry.item.link,
            },
          ]
        : [],
    )
    const built = buildDeliverablesZip(items, { untitled: t('Untitled') })

    if (!built.ok) {
      fail(
        built.reason === 'too_many_items'
          ? t('The ZIP can hold up to 200 deliverables.')
          : t('The ZIP can hold up to 50 MB.'),
      )

      return
    }
    const saved = await saveDeliverablesZip(zipName, built.bytes)

    if (saved.saved) toast.success(t('Saved zip'), t('{n} file(s)', { n: String(items.length) }))
  } catch (error) {
    toast.apiError(t('Download failed'), error)
  }
}
