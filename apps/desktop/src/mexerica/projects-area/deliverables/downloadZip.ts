// Reading the visible deliverables, packing them into a ZIP and saving it (MEP-1298).
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'

import { readDeliverable, saveDeliverablesZip } from './client'
import { ZIP_LIMITS, buildDeliverablesZip } from './exportZip'

import type { Deliverable, DeliverableSummary } from './contract'
import type { ZipDeliverable } from './exportZip'

type ReadEntry = { ok: true; item: Deliverable } | { ok: false; title: string }

type ZipMode = 'selected' | 'all'

const MB = 1024 * 1024
const fail = (reason: string) => toast.error(t('Could not make the ZIP'), reason)

const tooMany = (mode: ZipMode, count: number) =>
  mode === 'all'
    ? t('This list has {count} deliverables and the ZIP takes up to 200. Filter or select fewer.', {
        count: String(count),
      })
    : t('You selected {count} deliverables and the ZIP takes up to 200. Select fewer.', {
        count: String(count),
      })

const tooLarge = (mode: ZipMode, bytes: number) => {
  const size = `${String(Math.ceil(bytes / MB))} MB`

  return mode === 'all'
    ? t('This list adds up to {size} and the ZIP takes up to 50 MB. Filter or select fewer.', {
        size,
      })
    : t('The selection adds up to {size} and the ZIP takes up to 50 MB. Select fewer.', { size })
}

/** Reads each listed deliverable by id, builds the ZIP and saves it through the app dialog. */
export async function downloadDeliverablesZip({
  teamId,
  projectId,
  zipName,
  targets,
  mode,
}: {
  teamId: string
  projectId: string
  zipName: string
  targets: DeliverableSummary[]
  mode: ZipMode
}): Promise<void> {
  try {
    if (targets.length > ZIP_LIMITS.maxItems) {
      fail(tooMany(mode, targets.length))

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
          ? tooMany(mode, built.count)
          : tooLarge(mode, built.bytes),
      )

      return
    }
    const saved = await saveDeliverablesZip(zipName, built.bytes)

    if (saved.saved) toast.success(t('ZIP saved'), t('{n} file(s)', { n: String(items.length) }))
  } catch (error) {
    toast.apiError(t('Download failed'), error, {
      fallback: t('Something went wrong. Try again.'),
    })
  }
}
