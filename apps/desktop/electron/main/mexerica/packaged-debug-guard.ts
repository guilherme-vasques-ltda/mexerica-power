// The installed app takes no debugging switch: it exits before it opens a window or a session.
import { app } from 'electron'

const FORBIDDEN_SWITCHES = new Set([
  'allow-running-insecure-content',
  'browser-subprocess-path',
  'debug',
  'debug-brk',
  'disable-web-security',
  'gpu-launcher',
  'ignore-certificate-errors',
  'ignore-certificate-errors-spki-list',
  'inspect',
  'inspect-brk',
  'inspect-brk-node',
  'inspect-port',
  'inspect-publish-uid',
  'inspect-wait',
  'js-flags',
  'plugin-launcher',
  'ppapi-plugin-launcher',
  'remote-allow-origins',
  'remote-debugging-address',
  'remote-debugging-pipe',
  'remote-debugging-port',
  'renderer-cmd-prefix',
  'utility-cmd-prefix',
])
/** What the packaged smoke test passes; it runs on a throwaway profile (`app-paths.ts`). */
const SMOKE_SWITCHES = new Set(['remote-debugging-address', 'remote-debugging-port'])

/** The refused switches in a command line, by name only. */
export function findForbiddenSwitches(
  argv: readonly string[],
  platform: NodeJS.Platform,
): string[] {
  const prefix = platform === 'win32' ? /^(?:--?|\/)/u : /^--?/u

  return argv.slice(1).flatMap((arg) => {
    const match = prefix.exec(arg)

    if (!match) return []
    const name = arg.slice(match[0].length).split('=', 1)[0].toLowerCase().replaceAll('_', '-')

    return FORBIDDEN_SWITCHES.has(name) ? [name] : []
  })
}

type GuardedApp = {
  isPackaged: boolean
  commandLine: { hasSwitch: (name: string) => boolean }
  exit: (code: number) => void
}

export function guardPackagedBuild(
  target: GuardedApp,
  { argv, env, platform }: Pick<NodeJS.Process, 'argv' | 'env' | 'platform'>,
): void {
  if (!target.isPackaged) return

  const smoke = env.NUPHOS_E2E === '1' && Boolean(env.MEXERICA_SMOKE_HOME)
  // Chromium's own reading of the command line, besides ours.
  const seen = [...FORBIDDEN_SWITCHES].filter((name) => target.commandLine.hasSwitch(name))
  const refused = [...new Set([...findForbiddenSwitches(argv, platform), ...seen])].filter(
    (name) => !(smoke && SMOKE_SWITCHES.has(name)),
  )

  if (refused.length === 0) return
  console.error(`[security] the installed app does not accept: --${refused.join(', --')}`)
  target.exit(1)
}

guardPackagedBuild(app, process)
