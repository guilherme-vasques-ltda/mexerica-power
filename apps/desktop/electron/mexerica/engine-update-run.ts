import { run } from '../main/local-runtime/agent-cli.ts'
import { locateAgentCli } from '../main/local-runtime/agent-cli-find.ts'
import { installAgentCli } from '../main/local-runtime/agent-cli-install.ts'
import { latestAgentCliVersions, updateAgentCli } from '../main/local-runtime/agent-cli-update.ts'
import { versionOf } from '../main/local-runtime/agent-cli-version.ts'

import type { EngineMode } from './engine-updates.ts'
import type { LocalAgentProvider } from '../main/local-runtime/providers.ts'

const ANSI = new RegExp(`${String.fromCodePoint(27)}\\[[\\d;?]*[A-Za-z]`, 'gu')
/** A release number from the registry, possibly with a prerelease tag. */
const RELEASE = /^\d+\.\d+\.\d+[\w.-]{0,40}$/u
const plain = (text: string) => text.replaceAll(ANSI, '')

export async function engineVersion(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | undefined> {
  const file = await locateAgentCli(provider, env)

  return file ? versionOf(await run(file, ['--version'], env)) : undefined
}

/**
 * `opencode upgrade` ends with exit code 0 even when it fails, so its output says. A copy from the vendor
 * script older than 1.19 cannot cross to OpenCode 2 and the script refuses the newest release for it: it
 * steps to the last 1.x first, which then offers `--major`. Newer ones say so after a plain upgrade.
 */
async function updateOpenCode(
  env: NodeJS.ProcessEnv,
  latestOneX: () => Promise<string | undefined>,
): Promise<void> {
  const upgrade = async (args?: string[]) => {
    const output = plain(await updateAgentCli('opencode', env, args))

    if (/upgrade failed/iu.test(output)) throw new Error('OpenCode could not be upgraded.')

    return output
  }
  const first = await upgrade().catch(() => null)

  if (first !== null) {
    if (first.includes('upgrade --major')) await upgrade(['upgrade', '--major'])

    return
  }
  const version = await latestOneX()

  // It becomes an argument, and a .cmd goes through cmd.exe: only a release number gets there.
  if (!version || !RELEASE.test(version)) throw new Error('OpenCode could not be upgraded.')
  await upgrade(['upgrade', version])
  await upgrade(['upgrade', '--major']).catch(() => '')
}

/** One engine's update, the way its mode says (engine-update-mode.ts). */
export async function updateEngine(
  provider: LocalAgentProvider,
  mode: EngineMode,
  env: NodeJS.ProcessEnv,
  latestOneX = () => latestAgentCliVersions().then((versions) => versions.opencode),
): Promise<void> {
  if (mode === 'reinstall') return installAgentCli(provider, env)
  if (provider === 'opencode') return updateOpenCode(env, latestOneX)
  await updateAgentCli(provider, env)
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
