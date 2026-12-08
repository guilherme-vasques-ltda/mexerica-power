// The built-in skills the runtime installs are read by the model as they are, so their
// Markdown names the product from the brand. Scripts, and skills a team or person wrote,
// pass through untouched.
import { readdirSync } from 'node:fs'

import { getBuiltinSkillsDirectory } from '@/lib/agent/skill-store/inject'

import { brandForModel } from './model-brand'

// Two notes in the inherited monitoring skill describe the origin's own managed onboarding.
const SKILL_PHRASES: readonly (readonly [string, string])[] = [
  [
    "for managed-onboarding\n      teams Zeabur pre-configures this, so it's usually already there.",
    'when it is\n      already configured.',
  ],
  ['user to Integrations (or Zeabur-managed onboarding) first', 'user to Integrations first'],
]

let builtinSkills: ReadonlySet<string> | undefined

function isBuiltinSkill(name: string): boolean {
  builtinSkills ??= new Set(
    readdirSync(getBuiltinSkillsDirectory(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name),
  )

  return builtinSkills.has(name)
}

/** One skill file as the runtime should install it. */
export function brandSkillFile<F extends { relPath: string; content: Buffer }>(file: F): F {
  if (!file.relPath.endsWith('.md') || !isBuiltinSkill(file.relPath.split('/', 1)[0] ?? ''))
    return file
  const text = file.content.toString('utf8')
  const branded = SKILL_PHRASES.reduce(
    (out, [origin, ours]) => out.replace(origin, ours),
    brandForModel(text),
  )

  return branded === text ? file : { ...file, content: Buffer.from(branded, 'utf8') }
}
