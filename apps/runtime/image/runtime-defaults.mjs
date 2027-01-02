// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { trackTurns, turnPlace } from './mexerica/turn-running.mjs'
import { nuphosReplyImages } from './reply-images.mjs'
import { nuphosSessionHomeEnv } from './session-home.mjs'
import { nuphosOpenTeamSkills, nuphosShowTeamSkills } from './team-skills.mjs'

// Desktop's own skills sync takes it from here (adapter-patches.mjs).
export { nuphosOpenTeamSkills }

// Pull the team's skill bundle into a directory of this session's own (team-skills.mjs),
// and the owner's personal skills into the conversation's own home.
//
// A provisioned pod gets its skills pushed by the reconciler, which nothing can do for
// a container Nuphos never created. The backend instead delivers a one-conversation URL
// and token in the session's own environment, so the runtime fetches its own bundle.
//
// A session waits for both fetches, so its first turn already has them. Later turns
// re-sync before each prompt, and the running agent reads the change from disk.
// A session that already holds the current bundle is answered 304 without a file being
// read (#1923), so that wait is one round trip. Never fatal either — skills are an
// enrichment, not a precondition. The script allows itself two minutes, so the timeout
// here is the real budget and the kill is what enforces it.
export async function nuphosSyncRuntimeSkills(params, run) {
  const env =
    params?._meta?.claudeCode?.options?.env ??
    params?._meta?.['ai.nuphos/codex']?.env ??
    params?._meta?.['ai.nuphos/session']?.env ??
    {}
  const url = env.NUPHOS_RUNTIME_SKILLS_URL
  const token = env.NUPHOS_RUNTIME_SKILLS_TOKEN

  // Both or nothing: a backend that predates them sends neither.
  if (typeof url !== 'string' || typeof token !== 'string' || !url || !token)
    return { synced: Promise.resolve(false) }
  const { spawn } = await import('node:child_process')
  const path = await import('node:path')
  const fs = await import('node:fs/promises')
  const sync = (extra, timeoutMs = run?.timeoutMs ?? 20_000) =>
    new Promise((resolve) => {
      const child = spawn(run?.script ?? '/usr/local/bin/nuphos-sync-skills', {
        // The bundle credential is the only thing this child needs from us; it must not
        // inherit the agent's account or the runtime's transport keys.
        // Deliberately not NUPHOS_RUNTIME_WORKSPACE. The script mkdirs under it,
        // replaces files in it and recursively removes trees beneath it, so a path
        // chosen per session would be a write primitive pointed wherever the caller
        // liked. The image's own workspace is the script's default and the only one
        // a session can reach; an operator relocating it does so in the container's
        // environment, which this child does not inherit.
        env: {
          PATH: '/usr/local/bin:/usr/bin:/bin',
          HOME: '/home/node',
          NUPHOS_RUNTIME_SKILLS_URL: url,
          NUPHOS_RUNTIME_SKILLS_TOKEN: token,
          ...extra,
          ...(run?.env ?? {}),
        },
        stdio: ['ignore', 'ignore', 'ignore'],
        detached: process.platform !== 'win32',
      })
      const stop = () => {
        if (!child.pid) return
        try {
          // curl and jq are children of the script, so only the group going away
          // actually ends a fetch that has stopped making progress.
          if (process.platform === 'win32') child.kill('SIGKILL')
          else process.kill(-child.pid, 'SIGKILL')
        } catch {
          /* Already gone. */
        }
      }
      const timer = setTimeout(stop, timeoutMs | 0)

      child.once('error', () => {
        clearTimeout(timer)
        resolve(false)
      })
      child.once('close', (code) => {
        clearTimeout(timer)
        resolve(code === 0)
      })
    })

  const options = params?._meta?.claudeCode?.options
  const sessionHome = run?.sessionHome ?? nuphosSessionHomeEnv(env).HOME
  const openTeam = () =>
    nuphosOpenTeamSkills({
      // The script's own default workspace; see the note on the child's environment above.
      workspace: run?.workspace ?? '/workspace',
      home: options ? undefined : sessionHome,
      claudeOptions: options,
      hiddenSkills: env.NUPHOS_HIDDEN_SKILLS,
      download: async ({ into, revision, timeoutMs }) => {
        const ok = await sync(
          { NUPHOS_RUNTIME_SKILLS_INTO: into, NUPHOS_RUNTIME_SKILLS_REVISION: revision },
          timeoutMs,
        )

        // Nothing reads the result past the wait, so a failure would otherwise vanish with it.
        if (!ok) {
          process.stderr.write('runtime skills sync failed\n')

          return undefined
        }

        return fs.readFile(path.join(into, 'installed.json'), 'utf8').then(JSON.parse, (error) => {
          if (error?.code === 'ENOENT') return { unchanged: true }
          throw error
        })
      },
    })
  // The owner's personal skills go to this conversation's own home and are offered to
  // Claude Code as an additional directory, so no other conversation on the runtime
  // loads them. The home is derived from the conversation id, never taken from the
  // session. Only Claude's options and the shim's Pi (acp-shim.mjs) ask for them.
  const home =
    options || params?._meta?.['ai.nuphos/session']?.personalSkills ? sessionHome : undefined

  // A prompt re-syncs the team bundle too (#3365): one round trip, answered 304 when
  // nothing changed.
  if (!home) {
    const team = await openTeam()

    globalThis.nuphosRefreshSkills = (agent) => team.sync(5_000, agent)

    return { synced: Promise.resolve(team.synced), skills: team.names(), folder: team.folder }
  }
  const personal = path.join(home, 'personal-skills')
  const skills = path.join(personal, '.claude', 'skills')
  // Whose personal skills, if anyone's, can change between the turns of a live session.
  // OpenAB keeps the current turn's credential in its per-session directory, so this
  // runs again before every prompt and leaves the skills that credential allows, or
  // none. It reports whether the skills on disk changed.
  const revisionFile = path.join(path.join(personal, '.claude'), '.skills-revision')
  // Whose skills are on disk. Kept beside them rather than in this process, because a
  // reopened session finds whatever an earlier process left in this home.
  const holderFile = path.join(path.join(personal, '.claude'), '.skills-holder')
  const empty = async () => {
    for (const entry of await fs.readdir(skills).catch(() => []))
      await fs.rm(path.join(skills, entry), { recursive: true, force: true }).catch(() => {})
    await fs.rm(revisionFile, { force: true }).catch(() => {})
    await fs.rm(holderFile, { force: true }).catch(() => {})
  }
  // The part of the credential that says whose it is; the rest changes on every mint.
  const holder = (credential) => credential.split('.')[1] ?? ''
  const owner = () => fs.readFile(holderFile, 'utf8').catch(() => '')
  const credentialFor = async (atPrompt) => {
    const credentials = run?.credentialsDir ?? process.env.OPENAB_CREDENTIALS_DIR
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
    else if (
      await sync(
        { NUPHOS_RUNTIME_PERSONAL_SKILLS_DIR: personal, NUPHOS_RUNTIME_SKILLS_TOKEN: credential },
        timeoutMs,
      )
    ) {
      await fs.mkdir(path.dirname(holderFile), { recursive: true })
      await fs.writeFile(holderFile, holder(credential))
    }
    // A failed sync must not leave another member's skills in place. For the same
    // member it changes nothing: what is installed stays.
    else if (holder(credential) !== (await owner())) await empty()
  }

  // A session reads its skills when it starts, and the fetch runs behind it. So skills
  // left here for anyone but the member opening it are cleared first; that is local.
  const opener = holder(await credentialFor(false))

  if (!opener || opener !== (await owner())) await empty()
  const [team] = await Promise.all([openTeam(), syncPersonal().catch(() => {})])

  // A prompt only syncs the skills on disk. The running session picks a change up
  // through its own file watcher, and a new process reads it on start. Rebuilding the
  // session here meant tearing it down before resuming it, and a failed resume left
  // the runtime holding a connection with no session (#2612).
  globalThis.nuphosRefreshSkills = () =>
    Promise.all([team.sync(5_000), syncPersonal(5_000, true)]).catch(() => {})
  // Present even when empty, so a skill synced for a later turn is picked up.
  await fs.mkdir(skills, { recursive: true })
  if (options)
    options.additionalDirectories = [
      ...(options.additionalDirectories ?? []).filter((dir) => dir !== personal),
      personal,
    ]

  return { synced: Promise.resolve(team.synced), skills: team.names(), folder: team.folder }
}

// Run inside the native adapter once a session has discovered its controls,
// before OpenAB receives it or sends a prompt: on session/new, and again when a
// session is loaded or resumed. The backend sends the conversation's own
// settings (those it started with, then every change it confirmed), which the
// agent's restored state can lag: a change no turn followed is not on record.
export async function nuphosApplyRuntimeDefaults(agent, params, response) {
  const defaults = params._meta?.['ai.nuphos/runtimeDefaults']
  if (!defaults || Object.keys(defaults).length === 0) return response
  let options = response.configOptions
  const kindOf = (option) => {
    if (option.category === 'model' || option.id === 'model') return 'model'
    if (
      option.category === 'thought_level' ||
      ['reasoning_effort', 'effort', 'thinking'].includes(option.id)
    )
      return 'effort'
    if (['fast-mode', 'fast_mode', 'fast'].includes(option.id)) return 'fast'
  }
  for (const kind of ['model', 'fast', 'effort']) {
    const value = defaults[kind]
    if (value === undefined) continue
    const option = options?.find((entry) => kindOf(entry) === kind)
    // A value the agent does not offer (a model that lacks the saved effort, or an older
    // agent) or does not take leaves the session on the agent's own choice, new or
    // reopened alike: the session reports what it runs with.
    if (!option?.options?.some((choice) => choice.value === value)) continue
    if (option.currentValue === value) continue
    try {
      const updated = await agent.setSessionConfigOption({
        sessionId: response.sessionId ?? params.sessionId,
        configId: option.id,
        value,
      })
      options = updated?.configOptions ?? options
    } catch {
      // Claude Code checks a model with the provider before switching to it. Failing the
      // session over that would fail every turn of the conversation.
      process.stderr.write(`runtime default not applied: ${kind}\n`)
    }
  }
  const model = options?.find((entry) => kindOf(entry) === 'model')
  return {
    ...response,
    configOptions: options,
    ...(response.models && model
      ? { models: { ...response.models, currentModelId: model.currentValue } }
      : {}),
  }
}

// One bounded snapshot per conversation, in its persistent CLI home. A killed
// adapter cannot report failure, so an unfinished phase is deliberately left
// as running rather than being mislabelled as a timeout or a successful restore.
export async function nuphosTraceRestore(params, operation, restore) {
  const env =
    params?._meta?.claudeCode?.options?.env ??
    params?._meta?.['ai.nuphos/codex']?.env ??
    params?._meta?.['ai.nuphos/session']?.env ??
    {}
  const sessionId = env.NUPHOS_SESSION_ID
  let record = () => {}
  // Do not log arbitrary metadata, native error messages, prompts, or credentials.
  if (typeof sessionId === 'string' && /^[\da-f-]{36}$/iu.test(sessionId)) {
    try {
      const fs = await import('node:fs')
      const { join } = await import('node:path')
      const { homedir } = await import('node:os')
      const { createHash, randomUUID } = await import('node:crypto')
      const dir = join(
        process.env.HOME || process.env.USERPROFILE || homedir(),
        '.mexerica',
        'session-homes',
        createHash('sha256').update(sessionId).digest('hex'),
      )
      const attemptId = randomUUID()
      const file = join(dir, 'session-restore.json')
      const temporary = join(dir, `.session-restore-${attemptId}.tmp`)
      const started = performance.now()
      const steps = []
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
        fs.renameSync(file, join(dir, 'session-restore.previous.json'))
      } catch {
        /* First attempt or unavailable storage; stderr still works. */
      }
      record = (phase, status = 'running') => {
        const elapsedMs = Math.round(performance.now() - started)
        // Phase names are constants at the instrumented call sites.
        steps.push({ phase, elapsedMs })
        if (steps.length > 12) steps.shift()
        const snapshot = {
          event: 'agent.session.restore',
          sessionId,
          attemptId,
          operation,
          pid: process.pid,
          at: new Date().toISOString(),
          status,
          phase,
          elapsedMs,
          steps,
        }
        const line = `${JSON.stringify(snapshot)}\n`
        try {
          process.stderr.write(line)
        } catch {
          /* Diagnostics cannot fail a restore. */
        }
        try {
          fs.writeFileSync(temporary, line, { mode: 0o600 })
          fs.renameSync(temporary, file)
        } catch {
          try {
            fs.unlinkSync(temporary)
          } catch {
            /* Best effort only. */
          }
        }
      }
    } catch {
      /* A read-only home must not prevent session restoration. */
    }
  }
  let phase = 'skills-sync'
  const step = (next) => {
    phase = next
    record(phase)
  }
  step(phase)
  try {
    const result = await restore(step)
    record('complete', 'completed')
    return result
  } catch (error) {
    record(phase, 'failed')
    throw error
  }
}

// New sessions get their ID from the adapter. Restores can replay messages
// before returning, so install their stream handler before starting the replay.
export async function nuphosRunSession(agent, params, method, syncSkills) {
  const meta = params?._meta
  const env = meta?.claudeCode?.options?.env ?? meta?.['ai.nuphos/codex']?.env ?? {}

  trackTurns(agent)
  turnPlace(nuphosSessionHomeEnv(env).HOME)
  if (method === 'newSession') {
    await syncSkills(params)
    await nuphosShowTeamSkills(agent)
    const response = await agent.nuphos_newSession(params)
    const configured = await nuphosApplyRuntimeDefaults(agent, params, response)
    return nuphosReplyImages(agent, params, configured)
  }

  return nuphosTraceRestore(params, method, async (step) => {
    await syncSkills(params)
    await nuphosShowTeamSkills(agent)
    step('adapter-restore')
    nuphosReplyImages(agent, params, { sessionId: params.sessionId })
    try {
      const response = await agent[`nuphos_${method}`](params, step)
      return await nuphosApplyRuntimeDefaults(agent, params, response)
    } finally {
      await agent.nuphosFlushReplyImages?.(params.sessionId)
    }
  })
}
