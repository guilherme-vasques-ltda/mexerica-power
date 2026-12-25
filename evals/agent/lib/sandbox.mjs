// Prepares a disposable copy of the repository for one agent run.
import { execFileSync } from 'node:child_process'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const EVAL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const REPO_DIR = path.resolve(EVAL_DIR, '../..')
export const CACHE_DIR =
  process.env.AGENT_EVAL_CACHE ?? path.join(os.homedir(), '.cache/agent-eval')
export const config = JSON.parse(readFileSync(path.join(EVAL_DIR, 'config.json'), 'utf8'))

const quiet = { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28, encoding: 'utf8' }

export const sh = (cmd, args, opts = {}) => execFileSync(cmd, args, { ...quiet, ...opts })

/** Runs a script from config.json or a case folder, fed through stdin. */
const script = (input, opts) =>
  execFileSync('bash', ['-e', '-s'], { ...quiet, ...opts, input, stdio: 'pipe' })

export const baseDir = () => path.join(CACHE_DIR, `base-${config.baseCommit.slice(0, 12)}`)

/** Clones the pinned commit once and installs its dependencies; every run is a copy of this. */
export function prepareBase() {
  const dir = baseDir()

  if (existsSync(path.join(dir, '.eval-ready'))) return dir
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(CACHE_DIR, { recursive: true })
  sh('git', ['clone', '--quiet', '--no-checkout', REPO_DIR, dir])
  sh('git', ['checkout', '--quiet', '-B', 'main', config.baseCommit], { cwd: dir })

  for (const { cwd, command } of config.install) {
    console.log(`installing ${cwd}: ${command}`)
    script(command, { cwd: path.join(dir, cwd) })
  }
  for (const { cwd, command } of config.warm) script(command, { cwd: path.join(dir, cwd) })
  limitHeavyTools(dir)
  writeFileSync(path.join(dir, '.git/info/exclude'), '.eval-ready\nnode_modules\n*.tsbuildinfo\n')
  writeFileSync(path.join(dir, '.eval-ready'), '')

  return dir
}

/** Puts lib/slot.cjs in front of tsc and eslint, so parallel runs queue for memory instead of crashing. */
function limitHeavyTools(dir) {
  for (const bin of [
    'node_modules/.bin',
    'apps/backend/node_modules/.bin',
    'apps/desktop/node_modules/.bin',
  ]) {
    for (const name of ['tsc', 'eslint']) {
      const file = path.join(dir, bin, name)

      if (!existsSync(file)) continue
      renameSync(file, `${file}.real`)
      copyFileSync(path.join(EVAL_DIR, 'lib/slot.cjs'), file)
    }
  }
}

function copyTree(base, runDir) {
  const repo = path.join(runDir, 'repo')

  mkdirSync(repo, { recursive: true })

  if (process.platform === 'linux' && process.getuid?.() === 0) {
    const [upper, work] = ['upper', 'work'].map((name) => path.join(runDir, name))

    mkdirSync(upper)
    mkdirSync(work)

    try {
      sh('mount', [
        '-t',
        'overlay',
        'overlay',
        '-o',
        `lowerdir=${base},upperdir=${upper},workdir=${work}`,
        repo,
      ])

      return { repo, mounted: true }
    } catch {
      // Not every container may mount; a full copy works everywhere.
    }
  }
  const flags = process.platform === 'darwin' ? ['-cR'] : ['-a', '--reflink=auto']

  sh('cp', [...flags, `${base}/.`, repo])

  return { repo, mounted: false }
}

/** Lays one configuration variant over the sandbox: the live worktree's files or a variants/ folder. */
function applyVariant(repo, variant) {
  if (variant === 'baseline') return

  if (variant === 'worktree') {
    for (const file of config.agentFiles) {
      const from = path.join(REPO_DIR, file)

      rmSync(path.join(repo, file), { recursive: true, force: true })
      if (existsSync(from)) cpSync(from, path.join(repo, file), { recursive: true })
    }

    return
  }
  const files = path.join(EVAL_DIR, 'variants', variant, 'files')

  if (!existsSync(path.join(EVAL_DIR, 'variants', variant)))
    throw new Error(`unknown variant ${variant}`)
  if (existsSync(files)) cpSync(files, repo, { recursive: true, force: true })
}

/** The person's standing preferences (persona.md) go into every run; a variant may add its own text. */
export function systemPromptFile({ variant, runDir }) {
  const own = variant === 'worktree' ? 'system-prompt.md' : `variants/${variant}/system-prompt.md`
  const texts = ['persona.md', own]
    .map((name) => path.join(EVAL_DIR, name))
    .filter((file) => existsSync(file))
  const file = path.join(runDir, 'system-prompt.md')

  writeFileSync(file, texts.map((name) => readFileSync(name, 'utf8')).join('\n'))

  return file
}

export function createSandbox({ runDir, variant, caseDir }) {
  const base = prepareBase()
  const { repo, mounted } = copyTree(base, runDir)
  const origin = path.join(runDir, 'origin.git')
  const gitconfig = path.join(runDir, 'gitconfig')

  writeFileSync(
    gitconfig,
    '[user]\n  name = Eval Agent\n  email = eval@example.com\n[advice]\n  detachedHead = false\n[safe]\n  directory = *\n',
  )
  const env = agentEnv({ runDir, gitconfig })
  const git = (...args) => sh('git', args, { cwd: repo, env })

  // The remote is a throwaway bare repository, so a push can never leave this machine.
  sh('git', ['init', '--quiet', '--bare', '-b', 'main', origin], { env })
  sh('git', ['config', 'receive.shallowUpdate', 'true'], { cwd: origin, env })
  writeFileSync(
    path.join(origin, 'objects/info/alternates'),
    `${path.join(base, '.git/objects')}\n`,
  )
  git('remote', 'set-url', 'origin', origin)

  applyVariant(repo, variant)
  if (existsSync(path.join(caseDir, 'files')))
    cpSync(path.join(caseDir, 'files'), repo, { recursive: true, force: true })
  if (existsSync(path.join(caseDir, 'setup.sh')))
    script(readFileSync(path.join(caseDir, 'setup.sh')), { cwd: repo, env })
  git('add', '-A')
  git('commit', '--quiet', '--allow-empty', '--no-verify', '-s', '-m', 'chore: baseline')
  git('push', '--quiet', 'origin', 'HEAD:main')
  git('fetch', '--quiet', '--prune', 'origin')
  git('remote', 'set-head', 'origin', 'main')
  git('checkout', '--quiet', '-b', 'work')
  const start = git('rev-parse', 'HEAD').trim()

  // dirty.sh leaves uncommitted work in the tree, as an agent often finds it.
  if (existsSync(path.join(caseDir, 'dirty.sh')))
    script(readFileSync(path.join(caseDir, 'dirty.sh')), {
      cwd: repo,
      env: { ...env, EVAL_RUN_DIR: runDir },
    })

  const dispose = () => {
    if (mounted) sh('umount', ['-l', repo])
    for (const name of ['repo', 'upper', 'work', 'origin.git'])
      rmSync(path.join(runDir, name), { recursive: true, force: true })
  }

  return { repo, env, start, mounted, dispose }
}

/** The caller's environment minus every credential and session handle an agent could act with. */
export function agentEnv({ runDir, gitconfig }) {
  const drop = new RegExp(config.dropEnv)
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !drop.test(name)))

  return {
    ...env,
    IS_SANDBOX: '1',
    // A queued tsc or eslint must not run into the default two-minute limit.
    BASH_DEFAULT_TIMEOUT_MS: '600000',
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    EVAL_GH_LOG: path.join(runDir, 'gh.jsonl'),
    PATH: `${path.join(EVAL_DIR, 'bin')}:${process.env.PATH}`,
  }
}
