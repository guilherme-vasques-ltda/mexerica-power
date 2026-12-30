// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { missingFile } from '../../project-workspaces/store.ts'
import { localGit } from '../github-git/network.ts'

export type GitOptions = {
  env: {
    GIT_INDEX_FILE: string
    GIT_OBJECT_DIRECTORY: string
    GIT_ALTERNATE_OBJECT_DIRECTORIES: string
  }
  signal?: AbortSignal
}

export async function publicationPaths(root: string, signal?: AbortSignal) {
  const locate = async (name: string) =>
    (
      await localGit(root, ['rev-parse', '--path-format=absolute', '--git-path', name], { signal })
    ).trimEnd()

  return { index: await locate('index'), objects: await locate('objects') }
}

export async function withSnapshot<T>(
  locations: Awaited<ReturnType<typeof publicationPaths>>,
  signal: AbortSignal | undefined,
  run: (options: GitOptions) => Promise<T>,
) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'mep-publish-'))
  const index = path.join(directory, 'index')
  const objects = path.join(directory, 'objects')

  try {
    await mkdir(objects)
    await copyFile(locations.index, index).catch((error: unknown) => {
      if (!missingFile(error)) throw error
    })

    return await run({
      env: {
        GIT_INDEX_FILE: index,
        GIT_OBJECT_DIRECTORY: objects,
        GIT_ALTERNATE_OBJECT_DIRECTORIES: JSON.stringify(locations.objects),
      },
      signal,
    })
  } finally {
    await rm(directory, { force: true, recursive: true })
  }
}

/** Copy only approved Git objects. An abandoned preview leaves no objects in the repository. */
export async function installObjects(source: string, destination: string) {
  for (const prefix of await readdir(source)) {
    if (!/^[a-f0-9]{2}$/.test(prefix)) continue
    const directory = path.join(destination, prefix)

    await mkdir(directory, { recursive: true })
    for (const name of await readdir(path.join(source, prefix))) {
      if (!/^(?:[a-f0-9]{38}|[a-f0-9]{62})$/.test(name)) continue
      const temporary = path.join(directory, `tmp_obj_${randomUUID()}`)

      try {
        await copyFile(path.join(source, prefix, name), temporary)
        await rename(temporary, path.join(directory, name))
      } finally {
        await rm(temporary, { force: true })
      }
    }
  }
}
