import { tool } from 'ai'
import { z } from 'zod'

import { offSkillNames } from '@/mexerica/bot-packs/call-guard'
import { listedSkillManifest } from '@/mexerica/skill-approval/listed'

import { label, run, scopeInput } from './tools-team-skills-access'

import type { requireScopeAccess, ScopeNeed, SkillScopeName } from './tools-team-skills-access'

export type ScopeAccess = (
  scope: SkillScopeName,
  need: ScopeNeed,
) => ReturnType<typeof requireScopeAccess>

/** The skill_list tool: the scope's skills, without the team skills a Bot's owner turned off. */
export function createSkillListTool(
  access: ScopeAccess,
  teamId: string,
  conversationId?: string | null,
) {
  return tool({
    description:
      'List the skills stored in one scope: the team store (default) or, with `scope: "personal"`, the conversation owner\'s personal skills. Read-only. ' +
      'Use before `skill_create` or `skill_upsert` to see what already exists. Builtin skills are not listed.',
    inputSchema: z.object({ label, scope: scopeInput }),
    execute: async (input) =>
      run(async () => {
        const resolved = await access(input.scope, 'read')

        if (!resolved.ok) return resolved
        const manifest = await listedSkillManifest(resolved.scope)
        const off =
          input.scope === 'personal' || !conversationId
            ? new Set<string>()
            : await offSkillNames(conversationId, teamId)

        return {
          ok: true,
          scope: resolved.scope,
          skills: manifest.skills
            .filter((skill) => !off.has(skill.name))
            .map((skill) => ({
              name: skill.name,
              description: skill.description,
              fileCount: skill.fileCount,
            })),
          truncated: manifest.truncated,
        }
      }),
  })
}
