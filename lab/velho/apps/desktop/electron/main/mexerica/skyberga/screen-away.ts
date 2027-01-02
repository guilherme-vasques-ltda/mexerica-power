// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Whether the person left the Mac: with the screen locked, asleep or handed to another user, nobody
// there may be heard.
import type { PowerMonitor } from 'electron'

type Power = Pick<PowerMonitor, 'on' | 'off'>

export function watchScreenAway(power: Power, changed: () => void) {
  let locked = false
  let asleep = false
  let switched = false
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
  // macOS fast user switching leaves the screen unlocked and the Mac awake.
  const resign = () => {
    switched = true
    changed()
  }
  const active = () => {
    switched = false
    changed()
  }

  power.on('lock-screen', lock)
  power.on('unlock-screen', unlock)
  power.on('suspend', sleep)
  power.on('resume', wake)
  power.on('user-did-resign-active', resign)
  power.on('user-did-become-active', active)

  return {
    away: () => locked || asleep || switched,
    dispose() {
      power.off('lock-screen', lock)
      power.off('unlock-screen', unlock)
      power.off('suspend', sleep)
      power.off('resume', wake)
      power.off('user-did-resign-active', resign)
      power.off('user-did-become-active', active)
    },
  }
}
