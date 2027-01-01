// What a cited Agent is told of the project (MEP-2961): the same Instructions, rules and Wiki as
// the project's own Agent, and none of its folder or repositories work.
import { inert } from '../inert'
import { eligibleRules } from '../rule-validity'

import type { ProjectDoc } from '../schema'

export function renderVisitBlock(
  project: ProjectDoc,
  _workspacePath?: string,
  _notes?: unknown,
  rules = eligibleRules(project),
  _companyWiki?: boolean,
  wiki = '',
): string {
  const instructions = project.instructions.trim()

  return [
    '<mexerica_project>',
    `You were cited in the conversation of the project ${JSON.stringify(inert(project.name))}. Answer that message once; your last words are copied there under your name. You do not get the project's folder: use only what you already have.`,
    ...(instructions
      ? [
          'The team wrote these instructions for the project. Follow them in this conversation the way you follow team instructions.',
          '',
          inert(instructions),
        ]
      : []),
    ...(rules.length
      ? [
          '',
          'The project has these rules in force. Follow each one in this conversation; none of them gives you access you do not already have.',
          ...rules.map((rule) => `- ${inert(rule.text.replace(/\s+/gu, ' ').trim())}`),
        ]
      : []),
    ...(wiki ? ['', wiki] : []),
    '</mexerica_project>',
  ].join('\n')
}
