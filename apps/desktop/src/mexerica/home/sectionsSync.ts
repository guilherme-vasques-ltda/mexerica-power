import { applyEdit } from './sections.ts'
import { saveEdit } from './sectionsIo.ts'

import type { BotSectionsEdit, BotSectionsSnapshot } from './sections.ts'
import type { SectionsIo } from './sectionsIo.ts'

export type SectionsSync = {
  /** The server's list, as read: what a change is saved over. Returns what to show. */
  receive: (snapshot: BotSectionsSnapshot) => BotSectionsSnapshot
  /** Shows the change at once and saves it after the ones before; resolves when it is settled. */
  edit: (change: BotSectionsEdit) => Promise<void>
  ready: () => boolean
}

/**
 * Keeps what the server saved apart from what the person sees, which is that list with the
 * changes still on their way applied in order. Each change is saved over the revision the one
 * before it saved; one that cannot be saved is dropped and the list shown goes back to the
 * server's, which `onFailure` announces.
 */
export function createSectionsSync(
  io: SectionsIo,
  show: (snapshot: BotSectionsSnapshot) => void,
  onFailure: (conflict: boolean) => void,
): SectionsSync {
  let confirmed: BotSectionsSnapshot | undefined
  let pending: BotSectionsEdit[] = []
  let chain: Promise<void> = Promise.resolve()

  const visible = (base: BotSectionsSnapshot): BotSectionsSnapshot => ({
    ...base,
    sections: pending.reduce(applyEdit, base.sections),
  })

  async function save(change: BotSectionsEdit) {
    if (!confirmed) return
    const outcome = await saveEdit(change, confirmed, io)

    confirmed = outcome.snapshot
    pending = pending.slice(1)
    show(visible(confirmed))
    if (!outcome.saved) onFailure(outcome.conflict)
  }

  return {
    ready: () => confirmed !== undefined,
    receive(snapshot) {
      // A read that was in flight while a save landed must not bring an older list back.
      if (!confirmed || snapshot.revision >= confirmed.revision) confirmed = snapshot

      return visible(confirmed)
    },
    edit(change) {
      if (!confirmed) return Promise.resolve()
      pending = [...pending, change]
      show(visible(confirmed))
      const next = chain.then(() => save(change))

      chain = next.catch(() => {})

      return next
    },
  }
}
