// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { realpathSync } from 'node:fs'

import { locateAgentCli } from '../main/local-runtime/agent-cli-find.ts'
import { installAgentCli } from '../main/local-runtime/agent-cli-install.ts'
import { latestAgentCliVersions, updateAgentCli } from '../main/local-runtime/agent-cli-update.ts'
import { olderThan } from '../main/local-runtime/agent-cli-version.ts'
import { readCliVersion } from '../main/local-runtime/agent-cli.ts'

import type { EngineMode } from './engine-updates.ts'
import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

export const ANSI = new RegExp(`${String.fromCodePoint(27)}\\[[\\d;?]*[A-Za-z]`, 'gu')
/** A release number from the registry, possibly with a prerelease tag. */
const RELEASE = /^\d+\.\d+\.\d+[\w.-]{0,40}$/u
const plain = (text: string) => text.replaceAll(ANSI, '')

export async function engineVersion(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  const file = await locateAgentCli(provider, env)

  return file ? readCliVersion(provider, file, env) : undefined
}

const majorOf = (version?: string) => Number.parseInt(version ?? '', 10)

/**
 * `opencode upgrade` ends with exit code 0 even when it fails, so its output says. It stays on the
 * installed major: the `--major` step it offers is never taken. A copy from the vendor script older than
 * 1.19 cannot cross to 2 and the script refuses the newest release for it: it steps to the newest
 * release of the installed major.
 */
async function updateOpenCode(
  env: NodeJS.ProcessEnv,
  latest: () => Promise<string | undefined>,
  checked?: string,
): Promise<void> {
  const upgrade = async (args?: string[]) => {
    const output = plain(await updateAgentCli('opencode', env, args, checked))

    if (/upgrade failed/iu.test(output)) throw new Error('OpenCode could not be upgraded.')
  }

  if (
    await upgrade().then(
      () => true,
      () => false,
    )
  )
    return
  const installed = majorOf(await engineVersion('opencode', env))
  const version = await latest()

  // It becomes an argument, and a .cmd goes through cmd.exe: only a release number of the installed major gets there.
  if (
    !version ||
    !RELEASE.test(version) ||
    installed < 1 ||
    Number.isNaN(installed) ||
    majorOf(version) !== installed
  )
    throw new Error('OpenCode could not be upgraded.')
  await upgrade(['upgrade', version])
}

/** One engine's update, the way its mode says (engine-update-mode.ts). */
export async function updateEngine(
  provider: LocalAgentProvider,
  mode: EngineMode,
  env: NodeJS.ProcessEnv,
  latest = () => latestAgentCliVersions().then((versions) => versions[provider]),
  checked?: string,
): Promise<void> {
  if (mode === 'reinstall') return installAgentCli(provider, env)
  if (provider === 'opencode') return updateOpenCode(env, latest, checked)
  const newest = await latest()

  // `codex update` reinstalls a current copy too, and its program is missing while it does.
  if (newest && newest === (await engineVersion(provider, env))) return
  await updateAgentCli(provider, env, undefined, checked)
  if (
    provider !== 'codex' ||
    !newest ||
    !checked ||
    !realpathSync(checked).includes('/node_modules/')
  )
    return
  // It runs the first npm of the shell, which may keep its programs somewhere else.
  const now = await readCliVersion(provider, checked, env)

  if (!now || olderThan(now, newest))
    throw new Error('The update went to another copy of the program.')
}

/**
 * Whether a task runs here, asked fresh of the agents. When they cannot answer it counts as running, so
 * the round is skipped: an update must never start under a turn that is still going.
 */
export async function engineBusy(activity: {
  inTurn: () => Promise<boolean>
  busy: () => boolean
}): Promise<boolean> {
  try {
    return (await activity.inTurn()) || activity.busy()
  } catch {
    return true
  }
}
