import { findSecrets } from '@/lib/secrets/scan'

import { isSecretPath } from '../../../../../packages/redaction/src/secret-path.ts'

import type { FolderVersionView, GuestFile, PublishedGuestFile } from './contract'
import type { Version } from './store'

function safePath(path: string) {
  return (
    !/[\p{Cc}\\:]/u.test(path) &&
    !path
      .split('/')
      .some(
        (part) =>
          !part || part.trimEnd() === '.' || part.trimEnd() === '..' || /^\.git[. ]*$/iu.test(part),
      ) &&
    !isSecretPath(path)
  )
}

export async function filterVersion(input: GuestFile[]) {
  const files: PublishedGuestFile[] = []
  const hiddenPaths = new Set<string>()

  for (const { patch, ...file } of input) {
    const paths = file.previousPath ? [file.path, file.previousPath] : [file.path]

    if (!paths.every(safePath)) {
      hiddenPaths.add(file.path)
      continue
    }
    if (patch && !file.omitted) {
      const withoutDiffMarks = patch.replace(/^[+\- ]/gmu, '')

      if (
        (await findSecrets(withoutDiffMarks)).length ||
        (withoutDiffMarks !== patch && (await findSecrets(patch)).length)
      ) {
        hiddenPaths.add(file.path)
        files.push({ ...file, omitted: 'protected' })
        continue
      }
      files.push({ ...file, patch })
    } else files.push(file)
  }

  return { files, hiddenPaths: [...hiddenPaths] }
}

export const versionView = ({ publishedAt, files }: Version): FolderVersionView => ({
  publishedAt: publishedAt.toISOString(),
  files: files.map(({ patch: _patch, ...file }) => file),
})

export const versionKey = ({ revision, publishedAt }: Pick<Version, 'revision' | 'publishedAt'>) =>
  revision ?? publishedAt.toISOString()
