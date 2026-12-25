import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import {
  decideErrorToast,
  isAccountGone,
  isLegalConsentRequired,
  parseAtlasError,
} from '../../api/errors'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { localizedServerError } from '../serverErrors'

import { uploadDriveFile } from './client'
import { MAX_DRIVE_UPLOAD } from './contract'

import type { DriveTarget } from './contract'
import type { DragEvent } from 'react'

type Place = { teamId: string; userId: string; target: DriveTarget | null; folder: string }
/** Where and as whom the files go, kept with them: what is open by the time they go may be another. */
type Batch = { team: string; user: string; to: DriveTarget; path: string; files: File[] }
/** A file that did not go, and what stopped it. */
type Left = { file: File; error: unknown }

/** Nothing answered: offline, a timeout, or a transfer cut short. */
export function unanswered(error: unknown) {
  return (error as { status?: number }).status === 0
}

/** Why a file did not go, if there is anything to say: a refusal passes the same gate as a toast. */
function reason({ file, error }: Left): string {
  if (file.size > MAX_DRIVE_UPLOAD) return t('Choose a file up to 100 MiB.')
  if (unanswered(error)) return t('Check your connection and try again.')
  if (decideErrorToast(error).action !== 'show') return ''

  // The link the bytes go to knows no account or language, so the server's own words may be English.
  return localizedServerError(parseAtlasError(error).code, t('Something went wrong. Try again.'))
}

/** A long name keeps its start and its end, where the number and the extension are. */
const short = (name: string) =>
  name.length > 28 ? `${name.slice(0, 14)}…${name.slice(-13)}` : name

/** The files by reason, each reason beside its own; a few names say which they were. */
function whatIsLeft(left: Left[]): string {
  const reasons = new Map<string, string[]>()

  for (const item of left) {
    const why = reason(item)

    reasons.set(why, [...(reasons.get(why) ?? []), short(item.file.name)])
  }
  const shown = reasons.size > 1 ? 1 : 3

  return [...reasons]
    .map(([why, names]) => {
      const more = names.length - shown
      const which = names.slice(0, shown).join(', ')
      const files = more > 0 ? `${which} ${t('+{count} more', { count: more })}` : which

      return why ? `${files}: ${why}` : files
    })
    .join(' · ')
}

/** Sends files into the open folder, one after the other, from the button or from a drop. */
export function useDriveUpload({ teamId, userId, target, folder }: Place) {
  const upload = useMutation(
    {
      // Files dropped meanwhile wait for the ones going out.
      scope: { id: 'drive-upload' },
      mutationFn: async ({ team, user, to, path, files }: Batch) => {
        const failed: Left[] = []

        for (const [index, file] of files.entries()) {
          try {
            await uploadDriveFile(team, user, to, path, file)
          } catch (error) {
            failed.push({ file, error })
            // A refusal is about this file. With no answer at all, the others would only wait too.
            if (unanswered(error)) return { failed, untried: files.slice(index + 1) }
          }
        }

        return { failed, untried: [] }
      },
      onSuccess: ({ failed, untried }, { files, ...place }) => {
        const last = failed.at(-1)

        if (!last) {
          toast.success(
            files.length === 1
              ? t('File uploaded')
              : t('{count} files uploaded', { count: files.length }),
          )

          return
        }
        if (failed.some(({ error }) => isAccountGone(error) || isLegalConsentRequired(error)))
          return
        const left = [...failed, ...untried.map((file) => ({ file, error: last.error }))]
        // The ones never tried go first, so a file that always fails does not hold them back.
        const again = [...untried, ...failed.map(({ file }) => file)].filter(
          (file) => file.size <= MAX_DRIVE_UPLOAD,
        )

        toast.apiError(
          left.length === 1 ? t('Could not upload the file') : t('Upload failed'),
          // Without its code: the words below already say it, beside the files it is about.
          new Error(parseAtlasError(last.error).message),
          {
            fallback: whatIsLeft(left),
            action: again.length
              ? {
                  label: t('Try again'),
                  onClick: () => {
                    const taken = again.splice(0)

                    // A file sent twice is stored twice.
                    if (taken.length) upload.mutate({ ...place, files: taken })
                  },
                }
              : undefined,
            dedupe: false,
          },
        )
      },
      onSettled: (_, __, { team, user, to, path }) => {
        if (to.scope === 'bot')
          void queryClient.invalidateQueries({
            queryKey: [...queryKeys.team(team), 'mexerica-files', to.ref],
          })
        void queryClient.invalidateQueries({
          queryKey: [...queryKeys.team(team), 'drive', user, 'files', to, path],
        })
      },
    },
    queryClient,
  )

  return {
    uploading: upload.isPending,
    send: (files: File[]) => {
      if (target && files.length)
        upload.mutate({ team: teamId, user: userId, to: target, path: folder, files })
    },
  }
}

export type DriveUpload = ReturnType<typeof useDriveUpload>

/** Props of the area that takes files dragged from the computer, and whether some are over it. */
export function useFileDrop(enabled: boolean, send: (files: File[]) => void) {
  const [over, setOver] = useState(false)

  if (!enabled) return { over: false, zone: {} }
  const carriesFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files')

  return {
    over,
    zone: {
      onDragOver(event: DragEvent) {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setOver(true)
      },
      onDragLeave(event: DragEvent) {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
      },
      onDrop(event: DragEvent) {
        if (!carriesFiles(event)) return
        event.preventDefault()
        setOver(false)
        const folder = [...event.dataTransfer.items].some(
          (item) => item.webkitGetAsEntry()?.isDirectory,
        )

        if (folder) toast.error(t('Folders cannot be dropped here. Drop the files inside them.'))
        else send([...event.dataTransfer.files])
      },
    },
  }
}
