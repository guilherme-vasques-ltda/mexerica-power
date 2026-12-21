// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { boundedInt } from './env'

export const mexericaIdleMemoryMinutes = () =>
  boundedInt('MEXERICA_IDLE_MEMORY_MINUTES', 15, { min: 0, max: 55 })
