// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bool, boundedInt } from './env'

export const mexericaIdleMemoryMinutes = () =>
  boundedInt('MEXERICA_IDLE_MEMORY_MINUTES', 15, { min: 0, max: 55 })

/**
 * Emergency switch (MEP-904): the agent runtimes put an idle conversation's program to sleep and
 * resume it on the next message. False tells every connected runtime to stop doing it.
 */
export const mexericaIdleHibernationEnabled = () => bool('MEXERICA_IDLE_HIBERNATION', true)

export const mexericaIdleSessionHours = () =>
  boundedInt('MEXERICA_IDLE_SESSION_HOURS', 4, { min: 0, max: 720 })
