// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { appendQuery, call } from '../atlas/client'
import { requirePathId } from '../atlas/request-path'

import type {
  SkillArchiveChange,
  SkillArchiveResult,
  SkillArchiveStatus,
} from '../../shared/mexerica/skill-archive'
import type { SkillScope } from '../../shared/types/plan-types'

const route = (teamId: string, scope: SkillScope, tail = '') =>
  appendQuery(`/teams/${requirePathId(teamId, 'teamId')}/skills/archive${tail}`, { scope })

export const skillArchiveChannels = {
  'teamSkills:changeArchive': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    input: SkillArchiveChange,
  ) =>
    call<{ results: SkillArchiveResult[] }>('POST', route(teamId, scope), input, {
      retry: false,
      timeoutMs: 120_000,
    }),
  'teamSkills:archiveStatus': (
    _e: unknown,
    teamId: string,
    scope: SkillScope,
    input: SkillArchiveStatus,
  ) =>
    call<{ confirmed: string[] }>('POST', route(teamId, scope, '/status'), input, { retry: true }),
}
