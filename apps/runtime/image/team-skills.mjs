// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A team's skills, kept to the sessions of that team.
//
// Teams that share a computer or a container share the workspace, and every agent finds
// skills at fixed paths in it (`.claude/skills`, and `.agents/skills` and `skills`, which
// link to it). So those lead to a tree of only the built-in skills, whose names a backend
// reserves and whose content is the same for every team, and never to anything else there. Whatever else a team's bundle has goes to a
// directory of the one session that downloaded it, which the agent is pointed at:
//
// - Claude Code: a plugin (`<private>/team`, its skills named `team:<skill>`).
// - Every other agent: links in the conversation's own home, `~/.agents/skills`, where
//   Codex (as an extra root), OpenCode, Grok, DeepSeek Harness, Hermes, Pi and MiniMax
//   look, and `~/.codebuddy/skills` for CodeBuddy.
//
// A session starts from a full download, and keeps the revision it may later be confirmed by
// in this process's memory. A failed download leaves a new session without the
// team's skills and a running one with its own. Of the built-in ones already there, those that
// are still what their tree's record says stay.
//
// Nothing in the workspace is deleted unless that record, or a copy just downloaded, shows
// that the runtime put it there. What else is found at those paths may be a person's: it is
// moved beside them, to `kept-*`.
//
// Not a filesystem boundary, as the session home is not one.
//
// Shared by the image (runtime-defaults.mjs) and Desktop (skills-sync.mjs), which differ
// only in how they download a bundle.
import { createHash, randomUUID } from 'node:crypto'
import { rmSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { turnPlace } from './mexerica/turn-running.mjs'

// The built-in skills with scripts, for a backend that does not name its own in the bundle
// (`builtin`). Prompts and other skills call those scripts by their path in the workspace;
// one without any serves as well from a session's own directory, so it is not listed: a
// backend that old may not have it, and a team there may have a skill of that name.
export const BUILTIN_SKILLS = new Set(
  `_runtime aliyun architecture-diagram asana aws aws-ec2-ssh azure betterstack canva
  cloudflare composio-catalog design-canvas discord eksctl figma file-transfer firebase gcloud
  gcp-compute-engine-ssh git-signing github gitlab google-workspace helm hetzner huawei
  instructions jira k8s-monitoring knowledge-base kubectl linear linode loki microsoft-365
  notion nuphos-api nuphos-boards nuphos-dashboards nuphos-database plaud posthog resend
  sentry supabase tailnet-ssh tailscale tencent trello triggers upstash vercel volcengine
  zeabur`.split(/\s+/u),
)

const PREFIX = 'mexerica-skill-plugins-'
const HOME_SKILLS = [path.join('.agents', 'skills'), path.join('.codebuddy', 'skills')]
// What a tree made here holds: the digest of each skill. The tree is named after it.
const RECORD = '.installed.json'
// A tree a runtime made: `skills.builtin.<digest of the record>.<id>` here, `skills.<revision>.<id>` by
// sync-skills.sh and earlier runtimes.
const TREE = /^skills\.(?:builtin\.)?([\da-f]{64})\.[\da-f]+$/u
// Old enough that no session still starting can be building it.
const SETTLED_MS = 10 * 60 * 1000

const remove = (target) => fs.rm(target, { recursive: true, force: true })
const lstat = (target) => fs.lstat(target).catch(() => null)
const isDirectory = async (target) => Boolean((await lstat(target))?.isDirectory())
const list = (dir, options) => fs.readdir(dir, options).catch(() => [])
const shortId = () => randomUUID().slice(0, 8)
const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const toRecord = (digests) => JSON.stringify(Object.fromEntries(Object.entries(digests).sort()))

/** A digest of every file of a tree with its content and executable bit; undefined for one
 *  that cannot be read, is a link, or holds anything but files and directories. */
async function digestOf(root) {
  const files = []
  const walk = async (dir, prefix) => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(path.join(dir, entry.name), `${prefix}${entry.name}/`)
      else if (entry.isFile()) files.push(prefix + entry.name)
      else throw new Error('Not a file')
    }
  }

  try {
    const hash = createHash('sha256')

    if (!(await fs.lstat(root)).isDirectory()) return undefined
    await walk(root, '')
    for (const file of files.sort()) {
      const content = await fs.readFile(path.join(root, file))
      const executable = ((await fs.stat(path.join(root, file))).mode & 0o100) !== 0

      hash.update(`${file}\0${String(executable)}\0${String(content.length)}\0`).update(content)
    }

    return hash.digest('hex')
  } catch {
    return undefined
  }
}

/** Removes what a process killed before its exit left in the temporary directory. */
async function sweepPrivate() {
  for (const entry of await list(os.tmpdir())) {
    const owner = Number(/^mexerica-skill-plugins-(\d+)-/u.exec(entry)?.[1])

    if (!owner || owner === process.pid) continue
    try {
      process.kill(owner, 0)
    } catch (error) {
      if (error?.code === 'ESRCH') await remove(path.join(os.tmpdir(), entry)).catch(() => {})
    }
  }
}

/** Moves what the runtime did not make out of the agents' way: beside where it was, and under
 *  a name no agent reads. It may be a person's, so it is never deleted. */
async function setAside(target) {
  const name = path.basename(target).replace(/^\./u, '')
  const kept = path.join(path.dirname(target), `kept-${name}-${shortId()}`)

  try {
    await fs.rename(target, kept)
    tellKept(kept)
  } catch (error) {
    // Another session starting now moved it first.
    if (error?.code !== 'ENOENT') throw error
  }
}

/** The same for the entries `names` of a skills directory. One that cannot be moved stays. */
async function setEntriesAside(dir, names) {
  if (!names.length) return
  const kept = path.join(path.dirname(dir), `kept-skills-${shortId()}`)

  await fs.mkdir(kept)
  for (const name of names)
    await fs.rename(path.join(dir, name), path.join(kept, name)).catch(() => {})
  // Stays if there is something in it.
  await fs.rmdir(kept).catch(() => tellKept(kept))
}

function tellKept(kept) {
  process.stderr.write(
    `What Mexerica did not put in its own skills folder is now in ${kept}. ` +
      'To use a skill of your own, add it to your personal or team skills.\n',
  )
}

/** Makes `dir` a directory of the workspace's own. A link is not followed: it can lead to a
 *  person's real `~/.claude`. */
async function ownDirectory(dir) {
  const found = await lstat(dir)

  if (found && !found.isDirectory()) await setAside(dir)
  await fs.mkdir(dir, { recursive: true, mode: 0o700 })
}

/** The tree `.claude/skills` links to, if a runtime made it. */
async function linkedTree(claudeDir) {
  const target = await fs.readlink(path.join(claudeDir, 'skills')).catch(() => '')
  const tree = path.resolve(claudeDir, target)

  return path.dirname(tree) === claudeDir && TREE.test(path.basename(tree)) ? tree : undefined
}

/** Which skills of a tree are still what a session here put in it, with their digests; whether
 *  the tree is one of those at all (`own`); and whether it holds nothing else (`exact`). */
async function inspect(tree) {
  const same = {}

  try {
    const text = await fs.readFile(path.join(tree, RECORD), 'utf8')

    if (sha256(text) !== TREE.exec(path.basename(tree))[1]) return { same }
    const record = JSON.parse(text)
    const names = await list(tree)

    for (const name of names) {
      const digest = await digestOf(path.join(tree, name))

      if (digest && Object.hasOwn(record, name) && record[name] === digest) same[name] = digest
    }

    return { same, own: true, exact: names.length === Object.keys(same).length + 1 }
  } catch {
    return { same: {} }
  }
}

/**
 * Leaves the built-in skills of a bundle just downloaded where every team's sessions look, or
 * without one (`from`) those already there that nobody has changed: other sessions use them.
 *
 * The path is a link, moved in one step to a new tree whenever the one it leads to is not
 * exactly right. So nothing has to be deleted when a session starts, and one
 * using the tree notices nothing.
 */
async function shareBuiltin(workspace, from, builtin) {
  const claudeDir = path.resolve(workspace, '.claude')
  const skills = path.join(claudeDir, 'skills')
  const link = path.join(claudeDir, `.skills-link.${shortId()}`)
  const made = []
  let replaced
  const unsafe = async () =>
    (await isDirectory(claudeDir)) &&
    (await lstat(skills)) &&
    !(await inspect((await linkedTree(claudeDir)) ?? skills)).exact

  try {
    await ownDirectory(claudeDir)
    // It named a whole bundle; an earlier runtime started here again must download one.
    await fs.rm(path.join(claudeDir, '.skills-revision'), { force: true }).catch(() => {})
    const current = await linkedTree(claudeDir)
    const { same, own, exact } = await inspect(current ?? skills)
    let wanted = same

    if (from) {
      wanted = {}
      for (const name of await list(from))
        if (builtin.has(name)) wanted[name] = await digestOf(path.join(from, name))
    }
    const record = toRecord(wanted)

    if (!exact || toRecord(same) !== record) {
      const tree = path.join(claudeDir, `skills.builtin.${sha256(record)}.${shortId()}`)

      made.push(link, tree)
      await fs.mkdir(tree)
      for (const name of Object.keys(wanted))
        await fs.cp(path.join(from ?? current, name), path.join(tree, name), { recursive: true })
      await fs.writeFile(path.join(tree, RECORD), record)
      // Windows makes a junction, which needs no privilege but a full path.
      await fs.symlink(process.platform === 'win32' ? tree : path.basename(tree), link, 'junction')
      if ((await lstat(skills)) && !(await linkedTree(claudeDir))) await setAside(skills)
      // Windows cannot rename over a junction.
      if (process.platform === 'win32') await fs.rm(skills, { force: true })
      await fs.rename(link, skills)
      if (!own) replaced = current
    }
  } catch (error) {
    process.stderr.write(`could not share the built-in skills: ${String(error?.message)}\n`)
    for (const target of made) await remove(target).catch(() => {})
    // Only the built-in skills belong there: the path goes, or else the directory it is in, or
    // else (a file held open on Windows keeps both in place) every skill that can. Never
    // through a link that is still there.
    for (const target of [skills, claudeDir])
      if (await unsafe()) await setAside(target).catch(() => {})
    if ((await unsafe()) && (await isDirectory(skills)))
      await setEntriesAside(skills, await list(skills)).catch(() => {})
  }
  await linkAgentsSkills(workspace).catch((error) => {
    process.stderr.write(`could not link .agents/skills: ${String(error?.message)}\n`)
  })
  if (!from || !(await isDirectory(claudeDir))) return
  if (builtin.has('_runtime')) await writeSettings(claudeDir, from).catch(() => {})
  await retireTrees(claudeDir, from, replaced).catch(() => {})
}

/** `.agents/skills` is another name for the same tree, or, on Windows, not there. */
async function linkAgentsSkills(workspace) {
  const skills = path.join(workspace, '.agents', 'skills')
  const target = path.join('..', '.claude', 'skills')

  await ownDirectory(path.dirname(skills))
  if ((await fs.readlink(skills).catch(() => '')) === target) return
  if (await lstat(skills))
    await setAside(skills).catch(() =>
      setAside(path.dirname(skills)).then(() => fs.mkdir(path.dirname(skills))),
    )
  if (process.platform === 'win32') return
  await fs.symlink(target, skills).catch((error) => {
    if (error?.code !== 'EEXIST') throw error
  })
}

/** Clears the trees no longer linked to. What is still as a session put it there, or has the
 *  same content as in the bundle just downloaded, is the runtime's. Anything else may be a
 *  skill someone added, and is kept aside. `replaced`, which this session found linked and an
 *  earlier runtime or sync-skills.sh made, need not wait: nobody is building it. */
async function retireTrees(claudeDir, from, replaced) {
  const current = await linkedTree(claudeDir)

  for (const name of await list(claudeDir)) {
    const tree = path.join(claudeDir, name)
    const found = TREE.test(name) && tree !== current && (await lstat(tree))

    if (!found || !found.isDirectory()) continue
    if (tree !== replaced && Date.now() - found.mtimeMs < SETTLED_MS) continue
    try {
      // Another session clearing it too finds it recent, or gone.
      await fs.utimes(tree, new Date(), new Date())
      const claimed = tree.replace(/[^.]+$/u, shortId())

      await fs.rename(tree, claimed)
      const { same, own } = await inspect(claimed)
      const others = []

      for (const entry of await list(claimed)) {
        const digest = await digestOf(path.join(claimed, entry))
        const ours =
          (own && entry === RECORD) ||
          Object.hasOwn(same, entry) ||
          (digest && digest === (await digestOf(path.join(from, entry))))

        if (ours) await remove(path.join(claimed, entry)).catch(() => {})
        else others.push(entry)
      }
      await setEntriesAside(claimed, others)
      await fs.rmdir(claimed)
    } catch {
      // The next session tries again.
    }
  }
}

/** The agent's settings.json, which sits beside the skills rather than among them. */
async function writeSettings(claudeDir, from) {
  const source = await fs
    .readFile(path.join(from, '_runtime', 'settings.json'), 'utf8')
    .catch(() => undefined)

  if (source === undefined) return
  const target = path.join(claudeDir, 'settings.json')
  const incoming = path.join(claudeDir, `.settings.json.${randomUUID()}`)
  let content = source

  try {
    // An API key the runtime signed in with (claude-login.mjs) is the runtime's, not the team's.
    const key = JSON.parse(await fs.readFile(target, 'utf8')).env?.ANTHROPIC_API_KEY
    const next = JSON.parse(source)

    if (key)
      content = `${JSON.stringify({ ...next, env: { ...next.env, ANTHROPIC_API_KEY: key } }, null, 2)}\n`
  } catch {
    // None yet, or not readable: the bundle's as it is.
  }
  await fs.writeFile(incoming, content, { mode: 0o600 })
  await fs.rename(incoming, target)
}

/** Links the skills at `dir` into the conversation's home, and drops the links an earlier
 *  session of it left. A skill the conversation put there itself is not touched. */
async function linkIntoHome(home, dir, names) {
  for (const place of HOME_SKILLS) {
    const skills = path.join(home, place)

    await fs.mkdir(skills, { recursive: true, mode: 0o700 })
    for (const name of await list(skills)) {
      const target = await fs.readlink(path.join(skills, name)).catch(() => '')

      if (!target.includes(PREFIX)) continue
      if (!names.includes(name) || path.resolve(target) !== path.join(dir, name))
        await fs.rm(path.join(skills, name), { force: true })
    }
    for (const name of names)
      await fs.symlink(path.join(dir, name), path.join(skills, name), 'junction').catch(() => {})
  }
}

let shown

/**
 * Opens a session on its team's skills and resolves once they are in place, or could not be
 * downloaded (`synced`). `sync` brings them up to date and is run again before a prompt.
 *
 * `download({ into, revision, timeoutMs })` fetches the team's bundle unless it is still at
 * `revision`, writes its files under `into`/skills, and resolves to `{ revision, builtin }`,
 * to `{ unchanged: true }`, or to undefined when it failed.
 */
export async function nuphosOpenTeamSkills({
  workspace,
  home,
  claudeOptions,
  hiddenSkills,
  download,
}) {
  // Outside the workspace and every conversation's home, and gone with this process.
  const root = path.join(os.tmpdir(), `${PREFIX}${String(process.pid)}-${randomUUID()}`)
  const dir = path.join(root, 'team', 'skills')
  // The provider skills the backend names as unselected for this conversation.
  const hidden = String(hiddenSkills ?? '').split(',')
  let digest
  let files = []
  let own = []

  process.once('exit', () => rmSync(root, { recursive: true, force: true }))
  turnPlace(root)
  await sweepPrivate()
  if (home) await linkIntoHome(home, dir, own).catch(() => {})

  const install = async (bundle, staged) => {
    const builtin = Array.isArray(bundle.builtin) ? new Set(bundle.builtin) : BUILTIN_SKILLS

    await shareBuiltin(workspace, staged, builtin)
    for (const name of await list(staged))
      if (hidden.includes(name)) await remove(path.join(staged, name))
    // The revision goes first: a run that fails halfway is followed by a full download.
    team.revision = ''
    digest = await digestOf(staged)
    for (const name of await list(dir)) await remove(path.join(dir, name))
    const names = await list(staged)

    files = await list(staged, { recursive: true })
    for (const name of names) await fs.rename(path.join(staged, name), path.join(dir, name))
    // `_runtime` has the scripts other skills call by a path relative to their own.
    own = names.filter((name) => name === '_runtime' || !builtin.has(name))
    team.revision = bundle.revision
  }
  let running = Promise.resolve()
  const team = {
    /** The names of the team's own skills, those not at the shared path. */
    names: () => own.filter((name) => name !== '_runtime'),
    /** Where this program keeps them, apart from every home. */
    folder: dir,
    revision: '',
    // The revision the running agent has read (skills-reload.mjs).
    loaded: '',
    // Whether Codex has yet to be told (nuphosShowTeamSkills).
    changed: true,
    /** Whether the files are still the ones downloaded. If not, the next sync replaces them. */
    intact: async () => {
      const same = digest !== undefined && (await digestOf(dir)) === digest

      if (!same) team.revision = ''

      return same
    },
    // One at a time: the sync before a prompt can meet the one after the last turn.
    sync: (timeoutMs, agent) => {
      running = running.then(() => syncOnce(timeoutMs)).finally(() => nuphosShowTeamSkills(agent))

      return running
    },
  }
  const syncOnce = async (timeoutMs) => {
    const into = path.join(root, `incoming-${randomUUID()}`)

    try {
      // Again before each sync: a clean-up of the temporary directory may have taken it.
      await fs.mkdir(dir, { recursive: true, mode: 0o700 })
      if (claudeOptions) await writeManifest(path.dirname(dir))
      const found = await Promise.all(files.map((file) => lstat(path.join(dir, file))))

      if (found.includes(null)) team.revision = ''
      await fs.mkdir(into)
      const bundle = await download({ into, revision: team.revision, timeoutMs })

      if (!bundle) return false
      if (!bundle.unchanged) {
        await install(bundle, path.join(into, 'skills'))
        team.changed = true
      }
      if (home) await linkIntoHome(home, dir, own)

      return true
    } catch (error) {
      process.stderr.write(`could not install the team's skills: ${String(error?.message)}\n`)

      return false
    } finally {
      await remove(into).catch(() => {})
    }
  }

  team.synced = await team.sync()
  // Nothing was downloaded to compare the shared path with, which is then local.
  if (!team.synced) await shareBuiltin(workspace)
  team.loaded = team.revision
  shown = home ? { root: path.join(home, HOME_SKILLS[0]), team } : undefined
  if (claudeOptions && (await isDirectory(dir))) offerAsPlugin(claudeOptions, path.dirname(dir))

  return team
}

// Claude Code runs on user settings only, and then registers no skill from the working
// directory or from an additional one. A plugin loads whatever the setting sources are, so
// the team's skills are offered as one. A plugin can also carry hooks and MCP servers, so it
// holds nothing but a manifest and the skills.
//
// Personal skills are not offered this way. Claude Code keeps a plugin skill's content from
// the start of the session, so in a shared conversation a teammate's turn could still invoke
// the opener's personal skills after a refresh removed them from disk. They stay files in an
// additional directory, which the refresh does keep to the turn's own member.
function offerAsPlugin(claudeOptions, plugin) {
  claudeOptions.plugins = [
    ...(claudeOptions.plugins ?? []).filter(
      (other) => !path.basename(path.dirname(other?.path ?? '')).startsWith(PREFIX),
    ),
    { type: 'local', path: plugin },
  ]
}

async function writeManifest(plugin) {
  await fs.mkdir(path.join(plugin, '.claude-plugin'), { recursive: true })
  await fs.writeFile(
    path.join(plugin, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'team' }),
  )
}

/** Codex takes the conversation's skills as an extra root of its App Server, which reads them
 *  again on each call; its own home is the runtime's. Any other agent finds them by itself. */
export async function nuphosShowTeamSkills(agent) {
  const client = agent?.codexAcpClient?.codexClient

  if (!shown?.team.changed || typeof client?.sendRequest !== 'function') return
  shown.team.changed = false
  try {
    await client.sendRequest({
      method: 'skills/extraRoots/set',
      params: { extraRoots: [shown.root] },
    })
  } catch (error) {
    process.stderr.write(`Codex did not take the team's skills: ${String(error?.message)}\n`)
  }
}
