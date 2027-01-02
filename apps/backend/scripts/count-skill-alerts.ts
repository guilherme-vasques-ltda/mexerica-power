#!/usr/bin/env bun
// Counts what this version's check would do to the skills installed on this server. Run it with
// the new image before switching to it: bun scripts/count-skill-alerts.ts
// Reads only, and prints numbers and rule codes: no name, no team and no text.
import { skillRecords } from '../src/lib/agent/skill-store/metadata-types'
import { listSkillScopes } from '../src/lib/agent/skill-store/service'
import { closeDb, connectDb } from '../src/lib/db'
import { countInstalledSkills } from '../src/mexerica/skill-alerts/count'

try {
  await connectDb()
  // The store lists teams; a person's own skills are found by their records.
  const recorded = (await skillRecords().distinct('scope')) as string[]

  console.log(
    JSON.stringify(
      await countInstalledSkills(new Set([...(await listSkillScopes()), ...recorded])),
      null,
      2,
    ),
  )
} catch (error) {
  // The message of a storage error can have a team id and a skill name in it.
  console.error(`The count stopped: ${error instanceof Error ? error.name : 'unknown error'}`)
  process.exitCode = 1
} finally {
  await closeDb()
}
