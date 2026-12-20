// How a machine starts the computer's host, by its platform. Linux starts it as a Box does: the
// systemd user service, or the host itself on a CLI from before it. A Mac starts the launch agent
// the CLI installs, or the host itself when there is none.
import { AGENT_COMMAND } from '@/lib/agent/devices/box-instabox-client'

import type { BoxDriver, HostStart } from './types'

const MAC_AGENT = 'computer.mexerica.agent'

const MACOS_AGENT_COMMAND = `export PATH="$HOME/.local/bin:$HOME/.npm-global/bin:/opt/homebrew/bin:$PATH"; launchctl kickstart "gui/$(id -u)/${MAC_AGENT}" 2>/dev/null || pgrep -f "[h]ost.mjs" >/dev/null || (nohup nuphos agent >> "$HOME/Library/Logs/mexerica-agent.log" 2>&1 < /dev/null &)`

export function hostStartFor(
  driver: Pick<BoxDriver, 'macos'>,
  envs: Record<string, string>,
): HostStart {
  return { command: driver.macos ? MACOS_AGENT_COMMAND : AGENT_COMMAND, envs }
}
