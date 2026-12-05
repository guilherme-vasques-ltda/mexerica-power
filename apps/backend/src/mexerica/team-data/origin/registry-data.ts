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
  {
    collection: 'mexerica_box_departures',
    holds:
      "A deleted team's Boxes: owner, device, team, machine and the hash of its OpenRouter key",
    exported: false,
    why: 'Work in progress of the source server',
    keptBecause:
      "It goes in the team's erasure, once the provider confirmed the kill and the key's revocation",
  },
  {
    collection: 'mexerica_box_orphan_keys',
    holds:
      'An OpenRouter key being given to a Box, or one whose revocation failed once its Box was gone: its hash, team, owner and device',
    exported: false,
    why: 'Work in progress of the source server',
    keptBecause:
      'It goes once the key is on its Box or OpenRouter confirmed the revocation, in the team’s erasure or the sweep',
  },
]
