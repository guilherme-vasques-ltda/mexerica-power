import { CLOUD_RECOVERY_STATE } from '../cloud-recovery/store'

import type { TeamDataEntry } from './types'

export const CLOUD_RECOVERY_DATA: TeamDataEntry = {
  collection: CLOUD_RECOVERY_STATE,
  holds: 'Checksums of computer copies, restore receipts and locks; no files or recovery keys',
  exported: false,
  why: 'Local copy and restore state is not portable in a team ZIP',
  keptBecause: 'Retained with the copy evidence until an explicit recovery retention policy exists',
}
