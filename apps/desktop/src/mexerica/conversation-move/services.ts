// MEP-2644: what the server could prove, only by reading, about the destination's services. A server
// without the list, or a team outside the pilot, sends none and the dialog stays as it was.
import { t } from '../../i18n/index.ts'

export type ServiceState = 'available' | 'read_only' | 'unavailable' | 'unverified'
export type DestinationService = {
  kind: 'connection' | 'computer' | 'skill'
  key: string
  name?: string
  state: ServiceState
  reason?: string
}
export type DestinationServices = { revision: string; items: DestinationService[] }

/** A computer's own features alone never add a confirmation; something lost or in doubt does. */
export function servicesNeedReview(services: DestinationServices | undefined): boolean {
  return Boolean(
    services?.items.some(
      ({ kind, key, state }) =>
        state === 'unavailable' ||
        (state === 'unverified' && (kind !== 'computer' || key === 'whatsapp')),
    ),
  )
}

export function serviceName({ kind, key, name }: DestinationService): string {
  if (name) return name
  if (kind === 'skill') return t('Personal skills')
  if (key === 'browser') return t('Browser')
  if (key === 'terminal') return t('Terminal')
  if (key === 'screen') return t('Screen')
  if (key === 'whatsapp') return 'WhatsApp'
  if (key === 'gmail') return 'Gmail'

  return t('Connections')
}

export function serviceState(state: ServiceState): string {
  if (state === 'available') return t('Available|service')
  if (state === 'read_only') return t('Read-only')
  if (state === 'unavailable') return t('Unavailable')

  return t('Not verified')
}

export function serviceReason({ state, reason }: DestinationService): string | undefined {
  switch (reason) {
    case 'reconnect':
      return t('Needs to be connected again')
    case 'not_allowed':
      return t('Not allowed for this Agent')
    case 'agent_type':
      return t('This type of Agent does not support it')
    case 'tool_limit':
      return t('May not fit the tool limit of this type of Agent')
    case 'offline':
      return t('The computer is off or not responding')
    case 'paused':
      return t('Computer use is paused there')
    case 'turned_off':
      return t('Turned off there')
    case 'not_reported':
      return t('The app there does not report it and may need an update')
    case 'permission':
      return t('Depends on what the computer owner allows')
    case 'session_stays':
      return t('The linked number stays on the current computer')
    case undefined:
    default:
      return state === 'unverified' ? t('Could not be checked') : undefined
  }
}
