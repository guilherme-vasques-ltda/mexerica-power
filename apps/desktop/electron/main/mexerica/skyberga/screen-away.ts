// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether the person left the Mac: with the screen locked or asleep, nobody there may be heard.
import type { PowerMonitor } from 'electron'

type Power = Pick<PowerMonitor, 'on' | 'off'>

export function watchScreenAway(power: Power, changed: () => void) {
  let locked = false
  let asleep = false
  const lock = () => {
    locked = true
    changed()
  }
  const unlock = () => {
    locked = false
    changed()
  }
  const sleep = () => {
    asleep = true
    changed()
  }
  const wake = () => {
    asleep = false
    changed()
  }

  power.on('lock-screen', lock)
  power.on('unlock-screen', unlock)
  power.on('suspend', sleep)
  power.on('resume', wake)

  return {
    away: () => locked || asleep,
    dispose() {
      power.off('lock-screen', lock)
      power.off('unlock-screen', unlock)
      power.off('suspend', sleep)
      power.off('resume', wake)
    },
  }
}
