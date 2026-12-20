// MEP-1353: whether a move carries the conversation's own files, and what the dialog and toasts
// say about them. A server without these fields leaves the move as it was.
import { parseAtlasError } from '../../api/errors.ts'
import { locale, t } from '../../i18n/index.ts'
import { formatSize } from '../files/contract.ts'

import type { MoveDestinationCheck } from './destination.ts'

export type CarryFilesCheck = MoveDestinationCheck & { label?: string }

export type CarryFilesPlan = { carry: boolean; notice?: string }

type Target = { label: string }

/**
 * Whether to send `carryFiles` and what to say about the files before confirming.
 * Absent `files` means an old server or a conversation with a project: change nothing.
 */
export function carryFilesPlan(check: CarryFilesCheck | null, setting: boolean): CarryFilesPlan {
  const files = check?.files

  if (!files) return { carry: false }
  if ('unavailable' in files)
    return { carry: false, notice: t("This conversation's files stay on this computer.") }
  if (files.overLimit)
    return {
      carry: false,
      notice: t(
        "This conversation's files are larger than the limit to move (500 files or 200 MB). Only the conversation moves; the files stay on this computer.",
      ),
    }
  if (files.count === 0) return { carry: false }
  if (!setting)
    return { carry: false, notice: t("This conversation's files stay on this computer.") }

  const name = check.label ?? ''

  if (check.filesDestination !== 'ok')
    return {
      carry: false,
      notice: t(
        "Update the Mexerica app on {name} to move this conversation's files. Only the conversation moves for now.",
        { name },
      ),
    }

  const copied = formatSize(files.bytes, locale)
  const notice =
    files.count === 1
      ? t('1 file ({size}) from this conversation goes to {name}.', { size: copied, name })
      : t('{count} files ({size}) from this conversation go to {name}.', {
          count: String(files.count),
          size: copied,
          name,
        })

  return { carry: true, notice }
}

/** The line a failed file copy adds, after the conversation stayed where it was. */
const FILE_ERROR_REASONS = new Map<string, (destination: Target) => string>([
  [
    'conversation_files_over_limit',
    () => t("This conversation's files are larger than the limit to move (500 files or 200 MB)."),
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
export function fileMoveFailure(
  cause: unknown,
  stayedOn: Target,
  destination: Target,
): string | undefined {
  const { code } = parseAtlasError(cause)

  if (!code) return undefined
  const reason = FILE_ERROR_REASONS.get(code)

  if (!reason) return undefined

  return `${t('The conversation stayed on {name}.', { name: stayedOn.label })} ${reason(
    destination,
  )}`
}

/** A toast sentence for a finished file move, or undefined while it is still running. */
export function carriedFilesToast(
  view: {
    status: string
    count: number
    delivered: number
  },
  target: Target,
): { type: 'success' | 'error'; text: string; retry: boolean } | undefined {
  if (view.status === 'staging' || view.status === 'importing') return undefined
  if (view.status === 'done')
    return {
      type: 'success',
      retry: false,
      text:
        view.count === 1
          ? t('1 file copied to {name}.', { name: target.label })
          : t('{count} files copied to {name}.', {
              count: String(view.count),
              name: target.label,
            }),
    }
  if (view.status === 'partial')
    return {
      type: 'error',
      retry: true,
      text: t('{delivered} of {count} files copied to {name}. Some could not be verified.', {
        delivered: String(view.delivered),
        count: String(view.count),
        name: target.label,
      }),
    }

  return {
    type: 'error',
    retry: view.status === 'failed',
    text: t(
      'The files could not be copied to {name}. The conversation already moved; its files stay on the previous computer.',
      { name: target.label },
    ),
  }
}
