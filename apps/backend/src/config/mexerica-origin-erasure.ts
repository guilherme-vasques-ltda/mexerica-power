import { bool } from './env'

/**
 * Erasing what the inherited code keeps for deleted teams and accounts (MEP-183, MEP-204). On
 * unless set to false; `apply=false` keeps it to counting what it would erase.
 */
export function mexericaOriginErasureConfig() {
  return {
    /** Finds the teams and accounts past their 30 days. False turns the whole erasure off. */
    enabled: bool('MEXERICA_ORIGIN_ERASURE', true),
    /** Actually erases. False makes every run a dry run that only logs counts. */
    apply: bool('MEXERICA_ORIGIN_ERASURE_APPLY', true),
  }
}
