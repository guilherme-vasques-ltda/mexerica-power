import { bool } from './env'

/**
 * Erasing what the inherited code keeps for deleted teams and accounts (MEP-183). Off unless set;
 * when on, it only counts what it would erase until `apply` is set too.
 */
export function mexericaOriginErasureConfig() {
  return {
    /** Finds the teams and accounts past their 30 days and logs what each domain would erase. */
    enabled: bool('MEXERICA_ORIGIN_ERASURE', false),
    /** Actually erases. Without it, every run is a dry run with counts. */
    apply: bool('MEXERICA_ORIGIN_ERASURE_APPLY', false),
  }
}
