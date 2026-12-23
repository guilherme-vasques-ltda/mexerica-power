// Personal and shared work areas (tasks, people, notes): one registry entry per collection.
import { AREA_PREFERENCES_DATA } from '../area-preferences/store'
import { REPLY_SUGGESTIONS_DATA } from '../next-prompt/replies/store'
import { PERSONAL_NOTES_TEAM_DATA } from '../personal-notes/team-data'
import { PERSONAL_PEOPLE_TEAM_DATA } from '../personal-people/team-data'
import { NOTICE_SILENCE_DATA } from '../silence/store'
import { SHARED_TASK_DATA } from '../shared-tasks/erasure'
import { USAGE_SPIKE_DATA } from '../usage-spike/store'

import { PERSONAL_TASKS_TEAM_DATA } from './personal-tasks-data'

import type { TeamDataEntry } from './registry'

export const PERSONAL_WORK_TEAM_DATA: TeamDataEntry[] = [
  SHARED_TASK_DATA,
  PERSONAL_TASKS_TEAM_DATA,
  PERSONAL_PEOPLE_TEAM_DATA,
  PERSONAL_NOTES_TEAM_DATA,
  AREA_PREFERENCES_DATA,
  REPLY_SUGGESTIONS_DATA,
  NOTICE_SILENCE_DATA,
  USAGE_SPIKE_DATA,
]
