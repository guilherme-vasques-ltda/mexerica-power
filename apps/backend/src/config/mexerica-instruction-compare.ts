import { bool } from './env'

/** Compare a Bot's answers before and after new instructions. On unless set off. */
export function instructionCompareEnabled(): boolean {
  return bool('MEXERICA_INSTRUCTION_COMPARE', true)
}
