// MEP-1353: whether a move carries the conversation's own files, and what the dialog and toasts
// say about them. A server without these fields leaves the move as it was.
import { parseAtlasError } from '../../api/errors.ts'
import { locale, t } from '../../i18n/index.ts'
import { formatSize } from '../files/contract.ts'

import type { MoveDestinationCheck } from './destination.ts'

export type CarryFilesCheck = MoveDestinationCheck & { label?: string }

export type CarryFilesPlan = { carry: boolean; withoutFiles: boolean; notice?: string }

/** One sentence for why the files cannot go, followed by the same closing everywhere. */
function overLimitNotice(files: {
  count: number
  bytes: number
  overLimit?: 'files' | 'file_size' | 'total' | 'path'
}): string {
  let reason: string

  if (files.overLimit === 'file_size')
    reason = t('A file in this conversation is larger than 25 MB, the limit per file.')
  else if (files.overLimit === 'path') reason = t('A file in this conversation cannot be moved.')
  else
    reason = t(
      'This conversation has {count} files ({size}), over the limit of 500 files or 200 MB.',
      { count: String(files.count), size: formatSize(files.bytes, locale) },
    )

  return `${reason} ${t('Only the conversation moves; its files do not go along.')}`
}

type Target = { label: string }

/**
 * Whether to send `carryFiles` and what to say about the files before confirming.
 * Absent `files` means an old server or a conversation with a project: change nothing.
 */
export function carryFilesPlan(check: CarryFilesCheck | null, setting: boolean): CarryFilesPlan {
  const files = check?.files

  if (!files) return { carry: false, withoutFiles: false }
  if ('unavailable' in files)
    return {
      carry: false,
      withoutFiles: true,
      notice: t('Only the conversation moves; its files do not go along.'),
    }
  if (files.overLimit) return { carry: false, withoutFiles: true, notice: overLimitNotice(files) }
  if (files.count === 0) return { carry: false, withoutFiles: false }
  if (!setting)
    return {
      carry: false,
      withoutFiles: true,
      notice: t('Only the conversation moves; its files do not go along.'),
    }

  const name = check.label ?? ''

  if (check.filesDestination !== 'ok')
    return {
      carry: false,
      withoutFiles: true,
      notice: t(
        "Update the Mexerica app on {name} to move this conversation's files. Only the conversation moves; its files do not go along.",
        { name },
      ),
    }

  const copied = formatSize(files.bytes, locale)
  const notice =
    files.count === 1
      ? t('1 file ({size}) from this conversation goes along.', { size: copied })
      : t('{count} files ({size}) from this conversation go along.', {
          count: String(files.count),
          size: copied,
        })

  return { carry: true, withoutFiles: false, notice }
}

/** The line a failed file copy adds, after the conversation stayed where it was. */
const FILE_ERROR_REASONS = new Map<string, (destination: Target) => string>([
  [
    'conversation_files_over_limit',
    () =>
      t(
        "This conversation's files are over the limit to move. Only the conversation moves; its files do not go along.",
      ),
  ],
  ['conversation_files_timeout', () => t('Moving the files took too long. Try again.')],
  [
    'conversation_files_unsupported',
    () => t('Update the Mexerica app on the computer that has these files and try again.'),
  ],
  [
    'file_import_unsupported',
    (destination) =>
      t('Update the Mexerica app on {name} and try again.', { name: destination.label }),
  ],
  ['file_changed', () => t('A file changed while the conversation was moving. Try again.')],
])

/** A translated explanation for the file move's own error codes, never the server's raw text. */
export function fileMoveReason(cause: unknown, destination: Target): string | undefined {
  const { code } = parseAtlasError(cause)

  return code ? FILE_ERROR_REASONS.get(code)?.(destination) : undefined
}

export function fileMoveFailure(
  cause: unknown,
  stayedOn: Target,
  destination: Target,
): string | undefined {
  const reason = fileMoveReason(cause, destination)

  return reason && `${t('The conversation stayed on {name}.', { name: stayedOn.label })} ${reason}`
}

export type CarriedFilesToast = {
  type: 'success' | 'error'
  title: string
  description?: string
  retry: boolean
}

/** The toast for a finished file move, or undefined while it is still running. */
export function carriedFilesToast(
  view: { status: string; count: number; delivered: number },
  target: Target,
): CarriedFilesToast | undefined {
  if (view.status === 'staging' || view.status === 'importing') return undefined
  if (view.status === 'done')
    return {
      type: 'success',
      retry: false,
      title:
        view.count === 1
          ? t('1 file reached {name}', { name: target.label })
          : t('{count} files reached {name}', {
              count: String(view.count),
              name: target.label,
            }),
    }
  if (view.status === 'partial')
    return {
      type: 'error',
      retry: true,
      title: t('Only {delivered} of {count} files reached {name}', {
        delivered: String(view.delivered),
        count: String(view.count),
        name: target.label,
      }),
      description: t('Try again. If it keeps failing, move the conversation again.'),
    }
  if (view.status === 'failed')
    return {
      type: 'error',
      retry: true,
      title: t('The files did not reach {name}', { name: target.label }),
      description: t('The conversation already moved. Try again.'),
    }

  return {
    type: 'error',
    retry: false,
    title: t('The files did not reach {name}', { name: target.label }),
    description: t('The conversation already moved, but its files did not go along.'),
  }
}
