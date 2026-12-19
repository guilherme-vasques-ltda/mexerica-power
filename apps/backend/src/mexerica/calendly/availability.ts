import { AppError } from '@/lib/errors'

import { sealAvailable } from '../google-calendar/seal'

/** Native Calendly (MEP-1286): on by default, `MEXERICA_CALENDLY=false` turns it off. */
export const calendlySwitch = () =>
  !/^(?:0|false|no|off)$/iu.test(process.env.MEXERICA_CALENDLY ?? '')

/**
 * Whether people on this server may connect and use Calendly now: the switch is on and the key
 * that seals the Calendar's secrets is set, since the Calendly key is sealed with it.
 */
export function calendlyAvailable(): boolean {
  return calendlySwitch() && sealAvailable()
}

export function requireCalendly(): void {
  if (!calendlyAvailable()) {
    throw new AppError(404, 'calendly_unavailable', 'Calendly is not available on this server')
  }
}
