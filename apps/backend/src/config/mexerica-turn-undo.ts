import { bool } from './env'

/** Rounds a Bot runs on a person's computer carry their id there, to undo their file changes (MEP-1305). */
export function mexericaTurnUndoEnabled(): boolean {
  return bool('MEXERICA_TURN_UNDO', true)
}
