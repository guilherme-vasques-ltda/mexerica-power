// Mexerica (MEP-2839): a project's repository may be in a folder the person picked elsewhere on this
// computer, with a link to it in the project's folder. The Agent works through the link, and its own
// program asks before it reads or writes outside the folder it was started in, so the session is told
// of these folders. Only what the app wrote down counts, and only in that project's folder: a link an
// Agent makes gives it nothing.
//
// Serialized into the adapter with `.toString()`, so it must stay self-contained.
export async function mexericaLinkedRepos(
  params,
  file = process.env.MEXERICA_PROJECT_FOLDERS_FILE,
) {
  if (!file || typeof params?.cwd !== 'string') return
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const real = (folder) => fs.realpath(folder).catch(() => null)

  try {
    const { repos } = JSON.parse(await fs.readFile(file, 'utf8'))
    const here = await real(params.cwd)
    const folders = []

    for (const repo of Array.isArray(repos) ? repos : []) {
      if (!here || (await real(repo.root)) !== here) continue
      const link = await fs.readlink(path.join(repo.root, repo.name)).catch(() => null)

      if (link !== null && path.resolve(repo.root, link) === path.resolve(repo.path))
        folders.push(repo.path)
    }
    if (folders.length > 0)
      params.additionalDirectories = [
        ...new Set([...(params.additionalDirectories ?? []), ...folders]),
      ]
  } catch {
    // Without the list, the Agent asks before it touches a linked folder.
  }
}
