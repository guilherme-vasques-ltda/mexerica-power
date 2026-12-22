// MEP-1574: whether turns may be paused on this server.
import { config } from '@/config'
import { redisEnabled } from '@/lib/redis'

/**
 * What a pause holds back lives in the session's queue, which outlasts this process only in Redis.
 * Without it nothing is paused, announced or held. A seam for tests, which have no Redis.
 */
export const turnPauseStorage = { durable: () => redisEnabled() }

export const turnPauseActive = () => config.mexericaTurnPause.enabled && turnPauseStorage.durable()
