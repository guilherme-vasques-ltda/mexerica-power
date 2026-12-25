// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The sound of this Mac: a little louder or quieter, off and on. It touches no app and no window.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

export type VolumeAction = 'up' | 'down' | 'mute' | 'unmute'

/** About two presses of the volume key. */
const STEP = 12
const LIMIT_MS = 3000

/** `missing value` is an output with no volume of its own, such as some monitors. */
const change = (by: number) => `
set now to output volume of (get volume settings)
if now is missing value then error "no volume"
set wanted to now + (${String(by)})
if wanted > 100 then set wanted to 100
if wanted < 0 then set wanted to 0
set volume output volume wanted without output muted`

const SCRIPTS: Readonly<Record<VolumeAction, string>> = {
  up: change(STEP),
  down: change(-STEP),
  mute: 'set volume with output muted',
  unmute: 'set volume without output muted',
}

const osascript = async (script: string) => {
  await promisify(execFile)('/usr/bin/osascript', ['-e', script], { timeout: LIMIT_MS })
}

/** False when macOS refused or this output has no volume to change. */
export async function setVolume(action: VolumeAction, run = osascript): Promise<boolean> {
  try {
    await run(SCRIPTS[action])

    return true
  } catch {
    return false
  }
}
