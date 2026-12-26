// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Turns the sound of this Mac down while the person talks, and back after. A process of its own
// holds it down for as long as the app keeps its input open: if the app quits or crashes, that
// input closes and the sound comes back just the same.
import { spawn } from 'node:child_process'

import { setVolume } from '../volume.ts'

import type { VolumeAction } from '../volume.ts'

/** Nobody asks for this long. Past it, something was missed. */
const AT_MOST_MS = 60_000

/**
 * $1 runs AppleScript. A sound already off, low or with no volume of its own is left alone. What
 * the person changed meanwhile is what they want, so only the volume set here is undone.
 */
const HOLD = `
trap '' HUP INT TERM
volume() { "$1" -e 'set now to (get volume settings)' -e 'if output muted of now then return "off"' -e 'return output volume of now'; }
before=$(volume "$1") || exit 0
case $before in ''|*[!0-9]*) exit 0;; esac
[ "$before" -gt 15 ] || exit 0
"$1" -e "set volume output volume $((before * 3 / 10))" || exit 0
low=$(volume "$1")
cat >/dev/null
[ "$(volume "$1")" = "$low" ] || exit 0
"$1" -e "set volume output volume $before"
`

export function createQuiet({
  platform = process.platform,
  osascript = '/usr/bin/osascript',
  atMostMs = AT_MOST_MS,
}: { platform?: NodeJS.Platform; osascript?: string; atMostMs?: number } = {}) {
  let wanted = false
  let holding: { end: () => void; ended: Promise<void> } | null = null

  function hold() {
    // Its own group: what ends the app's processes together does not take this one along.
    const child = spawn('/bin/sh', ['-c', HOLD, 'sh', osascript], {
      stdio: ['pipe', 'ignore', 'ignore'],
      detached: true,
    })
    const end = () => {
      child.stdin.end()
    }
    const limit = setTimeout(end, atMostMs)

    child.stdin.on('error', () => {})
    limit.unref()
    child.unref()
    const ended = new Promise<void>((resolve) => {
      child.once('error', () => {
        resolve()
      })
      child.once('exit', () => {
        resolve()
      })
    }).then(() => {
      clearTimeout(limit)
      holding = null
      // Asked again while the sound was coming back: only now is there a volume to go back to.
      if (wanted && again) hold()
    })
    let again = false

    holding = {
      end() {
        again = true
        end()
      },
      ended,
    }
  }

  /** Asking twice is the same as once. */
  function set(on: boolean) {
    if (platform !== 'darwin' || on === wanted) return
    wanted = on
    if (!on) holding?.end()
    else if (!holding) hold()
  }
  /** Settles once the sound is back, for whoever is about to change it. */
  async function over() {
    set(false)
    await holding?.ended
  }

  return {
    set,
    over,
    /** "Turn it up" is about the volume the person had, not the one set here. */
    async setVolume(this: void, action: VolumeAction): Promise<boolean> {
      await over()

      return setVolume(action)
    },
  }
}
