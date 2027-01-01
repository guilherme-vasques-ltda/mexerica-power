// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { nuphosOpenTeamSkills } from '../../runtime/image/team-skills.mjs'
import { mexericaKeptFetch } from './mexerica/kept-fetch.mjs'
import { nuphosReloadSkillPlugins } from './skills-reload.mjs'

// Serialized into the adapter with `.toString()`, so it must stay self-contained: beside
// its own body it may name only what the adapter patch puts there (adapter-patches.mjs).
//
// A session waits for both fetches, bounded by their timeout, so its first turn already
// has them. Later turns re-sync before each prompt, and the running agent reads the
// change from disk. A session that already holds the current bundle is
// answered 304 without a file being read (#1923), so that wait is one round trip.
export async function nuphosLocalSyncSkills(params, options = {}) {
  const env =
    params?._meta?.claudeCode?.options?.env ??
    params?._meta?.['ai.nuphos/codex']?.env ??
    params?._meta?.['ai.nuphos/session']?.env ??
    {}
  const url = env.NUPHOS_RUNTIME_SKILLS_URL
  const token = env.NUPHOS_RUNTIME_SKILLS_TOKEN
  const workspace = options.workspace ?? process.env.NUPHOS_RUNTIME_WORKSPACE

  const none = { synced: Promise.resolve(false) }

  if (typeof url !== 'string' || typeof token !== 'string' || !url || !token || !workspace)
    return none
  if (!/^https?:\/\//u.test(url) || /[\u0000-\u001f"\\]/u.test(url + token)) return none
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const { randomUUID } = await import('node:crypto')
  // The team's skills go to a directory of this session's own (team-skills.mjs). The owner's
  // personal skills go to this conversation's own home and are offered to Claude Code as an
  // additional directory, so no other conversation loads them.
  const claudeOptions = params?._meta?.claudeCode?.options
  const sessionHome =
    options.sessionHome ??
    (typeof nuphosSessionHomeEnv === 'function' ? nuphosSessionHomeEnv(env).HOME : undefined)
  // Pi, through the shim (acp-shim.mjs), reads the same directory.
  const wantsPersonal = claudeOptions || params?._meta?.['ai.nuphos/session']?.personalSkills
  const personal = wantsPersonal && sessionHome && path.join(sessionHome, 'personal-skills')
  const safeRevision = /^[A-Za-z0-9._-]{1,128}$/u
  const keptFetch = mexericaKeptFetch()
  // Resolves to undefined when the backend confirms `installed` (304).
  const fetchBundle = async (bundleUrl, bearer, installed, timeoutMs) => {
    const headers = { authorization: `Bearer ${bearer}` }

    if (safeRevision.test(installed)) headers['if-none-match'] = `"${installed}"`
    const response = await keptFetch(bundleUrl, {
      headers,
      signal: AbortSignal.timeout(timeoutMs ?? options.timeoutMs ?? 20_000),
    })

    if (response.status === 304) return undefined
    if (!response.ok) throw new Error(`the server answered ${String(response.status)}`)
    const bundle = await response.json()

    if (!safeRevision.test(bundle?.revision ?? '') || !Array.isArray(bundle.files))
      throw new Error('not a skills bundle')

    return bundle
  }
  const writeFiles = async (files, staging) => {
    for (const file of files) {
      const relative = file?.path

      if (
        typeof relative !== 'string' ||
        !relative ||
        relative.startsWith('/') ||
        relative.includes('..') ||
        relative.includes('//') ||
        relative.includes('\\')
      )
        throw new Error(`unsafe runtime skill path: ${String(relative)}`)
      const destination = path.join(staging, relative)

      await fs.mkdir(path.dirname(destination), { recursive: true, mode: 0o700 })
      await fs.writeFile(destination, Buffer.from(String(file.contentBase64 ?? ''), 'base64'), {
        mode: file.executable === true ? 0o700 : 0o600,
      })
    }
  }
  const installPersonal = async (claudeDir, bearer, timeoutMs) => {
    const skillsDir = path.join(claudeDir, 'skills')
    const revisionFile = path.join(claudeDir, '.skills-revision')
    const lockDir = path.join(claudeDir, '.skills-sync.lock')
    const readRevision = () =>
      fs.readFile(revisionFile, 'utf8').then(
        (value) => value.trim(),
        () => '',
      )
    const exists = (target) =>
      fs.lstat(target).then(
        () => true,
        () => false,
      )

    try {
      await fs.mkdir(claudeDir, { recursive: true, mode: 0o700 })
      const bundle = await fetchBundle(
        `${url}?scope=personal`,
        bearer,
        (await exists(skillsDir)) ? await readRevision() : '',
        timeoutMs,
      )

      if (!bundle) return true
      // A backend that predates personal skills answers with the team bundle.
      if (bundle.scope !== 'personal') return true
      const staging = path.join(claudeDir, `.skills-sync.${randomUUID()}`)

      await fs.mkdir(staging, { mode: 0o700 })
      try {
        await writeFiles(bundle.files, staging)
        const deadline = Date.now() + 30_000

        for (;;) {
          try {
            await fs.mkdir(lockDir, { mode: 0o700 })
            break
          } catch {
            const stale = await fs.stat(lockDir).then(
              (stat) => Date.now() - stat.mtimeMs > 120_000,
              () => false,
            )

            if (stale) await fs.rm(lockDir, { recursive: true, force: true })
            else if (Date.now() > deadline) return false
            else await new Promise((resolve) => setTimeout(resolve, 200))
          }
        }
        try {
          if ((await exists(skillsDir)) && (await readRevision()) === bundle.revision) return true
          // Personal skills are replaced in place: a running Claude Code session watches
          // the directory it resolved at start and never follows a swapped symlink.
          if ((await fs.lstat(skillsDir).catch(() => null))?.isSymbolicLink())
            await fs.rm(skillsDir, { force: true })
          await fs.mkdir(skillsDir, { recursive: true, mode: 0o700 })
          // The marker goes first: a run cut off halfway must not leave a partial
          // tree that later runs take for the complete one.
          await fs.rm(revisionFile, { force: true })
          for (const entry of await fs.readdir(skillsDir))
            await fs.rm(path.join(skillsDir, entry), { recursive: true, force: true })
          for (const entry of await fs.readdir(staging))
            await fs.rename(path.join(staging, entry), path.join(skillsDir, entry))
          await fs.writeFile(`${revisionFile}.incoming`, bundle.revision, { mode: 0o600 })
          await fs.rename(`${revisionFile}.incoming`, revisionFile)
        } finally {
          await fs.rm(lockDir, { recursive: true, force: true })
        }

        return true
      } finally {
        await fs.rm(staging, { recursive: true, force: true })
      }
    } catch {
      return false
    }
  }

  const openTeam = () =>
    nuphosOpenTeamSkills({
      workspace,
      home: claudeOptions ? undefined : sessionHome,
      claudeOptions,
      hiddenSkills: env.NUPHOS_HIDDEN_SKILLS,
      download: async ({ into, revision, timeoutMs }) => {
        const bundle = await fetchBundle(url, token, revision, timeoutMs)

        if (!bundle) return { unchanged: true }
        await fs.mkdir(path.join(into, 'skills'))
        await writeFiles(bundle.files, path.join(into, 'skills'))

        return bundle
      },
    })

  // A prompt re-syncs the team bundle too (#3365): one round trip, answered 304 when
  // nothing changed.
  if (!personal) {
    const team = await openTeam()

    globalThis.nuphosRefreshSkills = (agent) => team.sync(5_000, agent)

    return { synced: Promise.resolve(team.synced), skills: team.names() }
  }
  const personalClaude = path.join(personal, '.claude')
  const personalSkills = path.join(personalClaude, 'skills')
  // Whose personal skills, if anyone's, can change between the turns of a live session.
  // OpenAB keeps the current turn's credential in its per-session directory, so this
  // runs again before every prompt and leaves the skills that credential allows, or
  // none.
  const revisionFile = path.join(personalClaude, '.skills-revision')
  // Whose skills are on disk. Kept beside them rather than in this process, because a
  // reopened session finds whatever an earlier process left in this home.
  const holderFile = path.join(personalClaude, '.skills-holder')
  const empty = async () => {
    for (const entry of await fs.readdir(personalSkills).catch(() => []))
      await fs
        .rm(path.join(personalSkills, entry), { recursive: true, force: true })
        .catch(() => {})
    await fs.rm(revisionFile, { force: true }).catch(() => {})
    await fs.rm(holderFile, { force: true }).catch(() => {})
  }
  // The part of the credential that says whose it is; the rest changes on every mint.
  const holder = (credential) => credential.split('.')[1] ?? ''
  const owner = () => fs.readFile(holderFile, 'utf8').catch(() => '')
  const credentialFor = async (atPrompt) => {
    const credentials = options?.credentialsDir ?? process.env.OPENAB_CREDENTIALS_DIR
    const refreshed = !credentials
      ? ''
      : await fs.readFile(path.join(credentials, 'NUPHOS_RUNTIME_SKILLS_TOKEN'), 'utf8').then(
          (value) => value.trim(),
          () => '',
        )
    const usable = refreshed && !/[\u0000-\u001f"\\]/u.test(refreshed)

    // Opening a session may use the credential the session came with. A prompt may
    // not: without this turn's own credential, nobody's personal skills are installed.
    // (With no credentials directory at all there is no per-turn credential to prefer;
    // OpenAB sets it for every session it runs.)
    return usable ? refreshed : atPrompt && credentials ? '' : token
  }
  const syncPersonal = async (timeoutMs, atPrompt) => {
    const credential = await credentialFor(atPrompt)

    if (!credential) await empty()
    else if (await installPersonal(personalClaude, credential, timeoutMs))
      await fs.writeFile(holderFile, holder(credential), { mode: 0o600 })
    // A failed sync must not leave another member's skills in place. For the same
    // member it changes nothing: what is installed stays.
    else if (holder(credential) !== (await owner())) await empty()
  }

  // A session reads its skills when it starts, and the fetch runs behind it. So skills
  // left here for anyone but the member opening it are cleared first; that is local.
  const opener = holder(await credentialFor(false))

  if (!opener || opener !== (await owner())) await empty()
  const [team] = await Promise.all([openTeam(), syncPersonal().catch(() => false)])

  // A prompt only syncs the skills on disk. The running session picks a change up
  // through its own file watcher (the personal tree is replaced in place for that), and
  // a new process reads it on start. Rebuilding the session here meant tearing it down
  // and resuming it, and a new conversation's first turn has nothing saved to resume:
  // the turn failed with -32002 and every later one with "Session not found". The
  // runtime image dropped the same rebuild in #2618.
  // A team skill that changed reaches the session too (nuphosReloadSkillPlugins).
  globalThis.nuphosRefreshSkills = (agent, params, afterTurn) =>
    Promise.all([team.sync(5_000), syncPersonal(5_000, true)])
      .then(([synced]) =>
        synced
          ? nuphosReloadSkillPlugins(agent, params?.sessionId, team, {
              attempts: afterTurn ? 5 : 1,
            })
          : false,
      )
      .catch(() => {})

  // Present even when empty, so a skill synced for a later turn is picked up.
  await fs.mkdir(personalSkills, { recursive: true, mode: 0o700 })
  if (claudeOptions)
    claudeOptions.additionalDirectories = [
      ...(claudeOptions.additionalDirectories ?? []).filter((dir) => dir !== personal),
      personal,
    ]

  return { synced: Promise.resolve(team.synced), skills: team.names() }
}
