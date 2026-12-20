import type {
  CalendlyAccount,
  CalendlyEffect,
  CalendlyNoticeSwitches,
  CalendlyState,
} from '../../../shared/mexerica/calendly'

/** The Calendly calls on the window API; the key goes to main once and never comes back. */
export type CalendlyWindowApi = {
  mexericaCalendlyList(teamId: string): Promise<CalendlyState | null>
  mexericaCalendlyConnect(teamId: string, key: string): Promise<CalendlyAccount>
  mexericaCalendlyRename(
    teamId: string,
    accountId: string,
    name: string | null,
  ): Promise<CalendlyAccount>
  mexericaCalendlySetBot(
    teamId: string,
    accountId: string,
    botId: string,
    effects: CalendlyEffect[],
  ): Promise<CalendlyAccount>
  mexericaCalendlySetNotices(
    teamId: string,
    accountId: string,
    switches: CalendlyNoticeSwitches,
  ): Promise<CalendlyAccount>
  mexericaCalendlyDisconnect(teamId: string, accountId: string): Promise<void>
}
