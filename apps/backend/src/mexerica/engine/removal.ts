// The one switch that starts retiring Mexerica Engine and OpenCode as an automatic stand-in.
// Off, every reader of these answers as before. Nothing is deleted with it.
import { config } from '@/config'

/** Announced with the queue capabilities; an app that does not know it behaves as before. */
export const engineRemovalCapabilities = () =>
  config.mexericaEngineRemoval ? { mexericaEngineRemoval: 1 } : {}

/** Whether an Agent of this team on Mexerica Engine is offered the way to Pi. */
export const piMoveOn = (teamId?: string) =>
  config.mexericaEnginePiMove ||
  config.mexericaEngineRemoval ||
  config.mexericaEnginePiMoveTeams.includes(teamId ?? '')
