import { config } from '@/config'

/** Tells the app this server compares a Bot's answers before and after new instructions. */
export const instructionCompareCapabilities = () => ({
  ...(config.mexericaInstructionCompare && { instructionCompare: 1 as const }),
})
