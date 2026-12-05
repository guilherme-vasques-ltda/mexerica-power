// The registry entries of the erasure of inherited data's own collections (MEP-183).
import type { TeamDataEntry } from '../registry'

export const ORIGIN_TEAM_DATA: TeamDataEntry[] = [
  {
    collection: 'mexerica_origin_erasure_jobs',
    holds: 'Each erasure of inherited data under way or done, with its counts once done',
    exported: false,
    why: 'Record of the source server',
    keptBecause: 'It is the proof of the erasure, and holds only an internal id, counts and dates',
  },
  {
    collection: 'mexerica_origin_erasure_manifests',
    holds: 'What each domain of an erasure under way found, saved before anything is destroyed',
    exported: false,
    why: 'Work in progress of the source server',
    keptBecause: 'It holds only internal ids, and goes when its erasure writes the receipt',
  },
]
