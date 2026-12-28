// #4140: an agent conversation removes a team skill it no longer needs, through the same
// `nuphos-tools` server that lets it create one, under the Skills page's role rule.
import { randomUUID } from 'node:crypto'

import { must } from './binding-access-scenarios.ts'
import { callTools } from './tool-calls.ts'

import type { Scenario } from './ui.ts'

type Answer = { ok?: boolean; deletedCount?: number; error?: string }

export const skillScenarios: Scenario[] = [
  {
    name: 'an agent conversation creates a throwaway team skill and deletes it',
    run: async (_page, stack) => {
      const name = `e2e-throwaway-${randomUUID().slice(0, 8)}`
      const answers = await callTools(stack, [
        ['skill_create', { name, description: 'Delete me', body: '# Throwaway' }],
        ['skill_delete', { name }],
        ['skill_delete', { name }],
      ])
      const [created, deleted, again] = answers.map(
        (answer) => (answer as { structuredContent?: Answer } | undefined)?.structuredContent,
      )

      must(created?.ok === true, `skill_create to succeed, got ${JSON.stringify(created)}`)
      must(
        deleted?.deletedCount === 1,
        `skill_delete to remove the skill, got ${JSON.stringify(deleted)}`,
      )
      must(
        again?.error?.startsWith('skill_not_found') === true,
        `a second delete to find nothing, got ${JSON.stringify(again)}`,
      )
      const response = await fetch(`${stack.apiUrl}/teams/${stack.teamId}/skills/manifest`, {
        headers: { authorization: `Bearer ${stack.token}` },
      })
      const manifest = (await response.json()) as { skills: { name: string }[] }

      must(
        !manifest.skills.some((skill) => skill.name === name),
        `the Skills page to no longer list ${name}, got ${JSON.stringify(manifest.skills)}`,
      )
    },
  },
]
