// Mexerica (MEP-2839): a project's repository may be in a folder the person picked elsewhere on this
// computer, with a link to it in the project's folder. The Agent works through the link, and its own
// program asks before it reads or writes outside the folder it was started in, so the session is told
// of these folders. Only what the app wrote down counts, and only in that project's folder: a link an
// Agent makes gives it nothing.
//
// Serialized into the adapters with `.toString()`, so each one uses nothing but the others.

/** The folders linked in the project's folder a session works in. */
export async function mexericaLinkedFolders(cwd, file = process.env.MEXERICA_PROJECT_FOLDERS_FILE) {
  if (!file || typeof cwd !== 'string') return []
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const real = (folder) => fs.realpath(folder).catch(() => null)
  const folders = []

  try {
    const { repos } = JSON.parse(await fs.readFile(file, 'utf8'))
    const here = await real(cwd)

    for (const repo of Array.isArray(repos) ? repos : []) {
      if (!here || (await real(repo.root)) !== here) continue
      const link = await fs.readlink(path.join(repo.root, repo.name)).catch(() => null)

      if (link !== null && path.resolve(repo.root, link) === path.resolve(repo.path))
        folders.push(repo.path)
    }
  } catch {
    // Without the list, the Agent asks before it touches a linked folder.
    return []
  }

  return [...new Set(folders)]
}

/** Opens a session with the folders linked there. */
export async function mexericaLinkedRepos(params, file) {
  const folders = await mexericaLinkedFolders(params?.cwd, file)

  if (folders.length > 0)
    params.additionalDirectories = [
      ...new Set([...(params.additionalDirectories ?? []), ...folders]),
    ]
}

/**
 * Claude Code takes its folders as it starts and never gives one up, so a message sent after the
 * person linked, changed or unlinked a folder starts it again on the same conversation, the way a
 * sign-out does. Never under a turn: the message after it does.
 */
export async function mexericaRelinkClaude(agent, sessionId, file) {
  const session = agent.sessions[sessionId]
  const made = session?.creationParams

  if (!made) return
  const folders = await mexericaLinkedFolders(made.cwd, file)
  const before = made.additionalDirectories ?? []

  if (folders.length === before.length && folders.every((folder) => before.includes(folder))) return
  if ((session.turnQueue ?? []).some((turn) => !turn.settled)) return
  made.additionalDirectories = folders
  session.needsSignOutRespawn = true
}
