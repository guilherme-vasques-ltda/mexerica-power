// When a bot woken by WhatsApp runs: for every team with MEXERICA_WHATSAPP_RUN_TURNS, or only for
// the teams in MEXERICA_WHATSAPP_TURN_TEAMS (a pilot), and only with the turn MCP's public
// https:// address set. Checked on every wake and on every call to the turn MCP.
import { whatsappReady } from './capabilities'
import { turnMcpUrlOk } from './wake-turn'

import type { MexericaWhatsappSettings } from '@/config/mexerica-whatsapp'

/** Some team may run turns: only then do the turn worker and the turn MCP start. */
export function turnsOn(settings: MexericaWhatsappSettings): boolean {
  return (
    whatsappReady(settings) &&
    (settings.runTurns === true || (settings.turnTeams ?? []).length > 0) &&
    turnMcpUrlOk(settings.turnMcpUrl ?? '')
  )
}

/** This team's bots run turns now. */
export function turnsOnFor(settings: MexericaWhatsappSettings, teamId: string): boolean {
  return (
    turnsOn(settings) && (settings.runTurns === true || (settings.turnTeams ?? []).includes(teamId))
  )
}
