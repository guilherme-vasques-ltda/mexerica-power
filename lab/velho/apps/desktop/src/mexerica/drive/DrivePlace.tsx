import { t } from '../../i18n'

import { placeLine } from './place'

import type { DriveDoc } from './contract'

/** One quiet line under the open document: where its revision is kept. */
export function PlaceLine({ doc }: { doc: DriveDoc }) {
  const line = placeLine(doc)

  return line ? <p className="px-7 pt-3 text-xs text-tertiary">{line}</p> : null
}

/** The team owner's reminder that the team's documents live on their computer. */
export function TeamPlaceNotice() {
  return (
    <p role="note" className="mb-3 rounded-md bg-state-hover px-3 py-2 text-secondary">
      {t(
        "The team's documents are on your computer. Connect a cloud so they are always available.",
      )}
    </p>
  )
}
