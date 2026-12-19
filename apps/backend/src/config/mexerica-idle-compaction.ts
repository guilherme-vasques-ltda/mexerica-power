import { bool } from './env'

/** Idle warm compaction (MEP-1208): compacts recurring Claude sessions before prompt cache expiry. */
export function mexericaIdleWarmCompactionEnabled(): boolean {
  return bool('MEXERICA_IDLE_WARM_COMPACTION', false)
}
