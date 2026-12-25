// Where a document is kept (MEP-427): the payer's own cloud or their computer, and what each
// refusal of the server means for the person.
import { parseAtlasError } from '../../api/errors.ts'
import { t } from '../../i18n/index.ts'

import type { DriveDoc, DriveHost, DrivePlace } from './contract'

export const CHOOSE_HOST = 'drive_choose_host'

const REFUSALS: Record<string, () => string> = {
  drive_no_place: () =>
    t('Connect your own storage or open Mexerica on a computer to keep documents.'),
  drive_host_offline: () =>
    t('The computer that keeps this document is off. Try again when it is on.'),
  drive_host_outdated: () => t('Update Mexerica on the computer that keeps the documents.'),
  [CHOOSE_HOST]: () => t('Choose which of your computers keeps your documents.'),
}

/** The sentence for a refusal about where documents are kept; any other code has none. */
export function drivePlaceError(code: string | undefined): string | undefined {
  return code && Object.hasOwn(REFUSALS, code) ? REFUSALS[code]!() : undefined
}

/** The same for a failed request, or that no server answered it. */
export function placeErrorOf(error: unknown) {
  const { code } = parseAtlasError(error)

  return code === 'server_unreachable'
    ? t('Check your connection and try again.')
    : drivePlaceError(code)
}

const PLACES: Record<Exclude<DrivePlace, 'computer'>, () => string> = {
  own: () => t('Kept in: own cloud'),
  operator: () => t('Kept in: the service storage'),
  server: () => t('Kept in: this server'),
}

export function placeLine(doc: Pick<DriveDoc, 'place' | 'placeLabel'>): string | undefined {
  if (doc.place === 'computer')
    return doc.placeLabel
      ? t('Kept in: computer {name}', { name: doc.placeLabel })
      : t('Kept in: a computer')

  return doc.place ? PLACES[doc.place]() : undefined
}

/** For a team document: whether the team's documents are on its reader's own computer. */
export function teamOnOwnComputer(doc: DriveDoc | undefined): boolean | undefined {
  if (doc?.scope !== 'team' || !doc.place) return undefined

  return doc.place === 'computer' && doc.placeMine === true
}

export function hostOption(host: DriveHost) {
  const notes = {
    ready: host.label,
    outdated: t('{name} · needs an update', { name: host.label }),
    off: t('{name} · off', { name: host.label }),
  }

  return { value: host.id, label: notes[host.state], disabled: host.state !== 'ready' }
}
