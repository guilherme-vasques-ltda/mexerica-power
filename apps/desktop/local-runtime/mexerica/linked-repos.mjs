// Mexerica (MEP-2839): a project's repository may be in a folder the person picked elsewhere on this
// computer, with a link to it in the project's folder. The Agent works through the link, and its own
// program asks before it reads or writes outside the folder it was started in, so the session is told
// of these folders. Only what the app wrote down for this account counts, and only in that project's
// folder: a link an Agent makes gives it nothing, nor does a folder from where it could write the list.
//
// Serialized into the adapters with `.toString()`, so each one uses nothing but the others.

/**
 * The folders linked in the project's folder a session works in. A project's own Bot works in a folder
 * of its own: the project's is given too, while the app says its `conversation` may have it. `reach`:
 * what the Agent's program may write to besides, without asking.
 */
export async function mexericaLinkedFolders(
  cwd,
  file = process.env.MEXERICA_PROJECT_FOLDERS_FILE,
  owner = process.env.MEXERICA_PROJECT_FOLDERS_OWNER,
  conversation = undefined,
  reach = [],
) {
  if (!file || !owner || typeof cwd !== 'string') return []
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const real = (folder) => fs.realpath(folder).catch(() => null)
  const read = async (name) => JSON.parse(await fs.readFile(name, 'utf8').catch(() => '{}'))

  try {
    const { repos } = await read(file)
    const here = await real(cwd)
    const data = await real(path.dirname(file))
    const holds = (folder, inner) => {
      const way = path.relative(folder, inner)

      return !path.isAbsolute(way) && way.split(path.sep)[0] !== '..'
    }

    if (!here || !data || holds(here, data)) return []
    const folders = new Set()
    const { bots } = await read(path.join(data, 'mexerica-project-bots.json'))
    const given = conversation ? bots?.[conversation] : undefined
    const root =
      given?.owner === owner && (await real(given.root)) === given.root && !holds(given.root, data)
        ? given.root
        : undefined

    if (root) folders.add(root)
    for (const repo of Array.isArray(repos) ? repos : []) {
      if (repo.owner !== owner || (await real(repo.root)) !== (root ?? here)) continue
      const link = await fs.readlink(path.join(repo.root, repo.name)).catch(() => null)

      if (link === null || path.resolve(repo.root, link) !== path.resolve(repo.path)) continue
      // Picked as a real folder: one that became a link leads somewhere the person did not pick.
      if ((await real(repo.path)) === repo.path && !holds(repo.path, data)) folders.add(repo.path)
    }
    const open = [here, ...(await Promise.all(reach.map(real)))].filter(Boolean)

    // One inside a folder the Agent already writes to could be moved and made a link within a turn,
    // and is not needed: the Agent reaches it from there.
    return [...folders].filter(
      (folder) =>
        !open.some((other) => holds(other, folder)) &&
        ![...folders].some((other) => other !== folder && holds(other, folder)),
    )
  } catch {
    // Without the list, the Agent asks before it touches a linked folder.
    return []
  }
}

/** The same for a turn of Codex, which writes to the temporary folders without asking. */
export async function mexericaLinkedForCodex(cwd, conversation, file, owner) {
  const { TMPDIR, TEMP, TMP } = process.env

  return mexericaLinkedFolders(cwd, file, owner, conversation, ['/tmp', TMPDIR, TEMP, TMP])
}

/** Opens a session with the folders linked there. */
export async function mexericaLinkedRepos(params, file, owner) {
  const folders = await mexericaLinkedFolders(params?.cwd, file, owner)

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
export async function mexericaRelinkClaude(agent, sessionId, file, owner) {
  const session = agent.sessions[sessionId]
  const made = session?.creationParams

  if (!made) return
  const conversation = made._meta?.claudeCode?.options?.env?.NUPHOS_SESSION_ID
  const folders = await mexericaLinkedFolders(made.cwd, file, owner, conversation)
  const before = made.additionalDirectories ?? []

  if (folders.length === before.length && folders.every((folder) => before.includes(folder))) return
  if ((session.turnQueue ?? []).some((turn) => !turn.settled)) return
  made.additionalDirectories = folders
  session.needsSignOutRespawn = true
}
