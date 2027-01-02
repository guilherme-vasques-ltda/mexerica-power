// The two repairs a person can confirm: taking a passage out of a skill and writing its description.
// Each one is about the exact files the person saw and is saved like any other edit, so the check,
// the role and the approval of team skills still apply.
import { putSkillObjects } from '@/lib/agent/skill-store/service'
import { getSkillsStore } from '@/lib/agent/skill-store/skills-s3'
import { etagsByRelativeKey, listSkillPackageObjects } from '@/lib/agent/skill-store/service/shared'
import { AppError } from '@/lib/errors'

import { scopeAlerts } from '../skill-alerts/store'
import { locate } from '../skill-validation/notes'
import { skillPackageDigest } from '../skill-validation/scan'
import { readSkillSnapshotObject, skillSnapshotChanged } from '../skill-validation/store-snapshot'

import { withDescription } from './header'

import type { NoteCode } from '../skill-validation/notes'
import type { SkillMutationContext } from '@/lib/agent/skill-store/service'

type Passage = { line: number; text: string }
type Target = { name: string; code: NoteCode; path: string }

const MOST_PASSAGES = 10
/** A longer passage is for the person to edit by hand. */
const LONGEST_PASSAGE = { lines: 12, characters: 2_000 }
const TIME_MS = 1_500

const cannotRemove = () =>
  new AppError(409, 'skill_passage_not_removable', 'This passage has to be edited by hand')

async function readPackage(scope: string, name: string) {
  const s3 = getSkillsStore()
  const objects = await listSkillPackageObjects(s3, scope, name)

  if (objects.length === 0) throw new AppError(404, 'skill_not_found', 'Skill not found')
  const prefix = `${scope}/skills/${name}/`
  const files = new Map<string, Buffer>()

  for (const object of objects)
    files.set(
      object.key.slice(prefix.length),
      await readSkillSnapshotObject(object, s3.getObjectBody.bind(s3)),
    )

  return { files, etags: etagsByRelativeKey(scope, objects), digest: skillPackageDigest(files) }
}

/** Every place in the file that gives the finding, and the file without them. */
export function takeOut(path: string, text: string, code: NoteCode) {
  if (!/\.(?:md|mdx|txt)$/iu.test(path)) throw cannotRemove()
  const deadline = performance.now() + TIME_MS
  const checkTime = () => {
    if (performance.now() > deadline) throw cannotRemove()
  }
  const header = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?=\r?\n|$)/u.exec(text)?.[0]
  const first = path === 'SKILL.md' && header ? header.split('\n').length : 0
  const lines = text.split('\n').map((words, index) => ({ words, line: index + 1 }))
  const passages: Passage[] = []

  for (;;) {
    const found = locate(
      path,
      lines.map(({ words }) => words),
      code,
      checkTime,
    )

    if (!found) break
    const taken = lines.slice(found.start, found.end)
    const words = taken.map((one) => one.words).join('\n')

    if (
      passages.length === MOST_PASSAGES ||
      found.start < first ||
      taken.length > LONGEST_PASSAGE.lines ||
      words.length > LONGEST_PASSAGE.characters
    )
      throw cannotRemove()
    passages.push({ line: taken[0]!.line, text: words.trim() })
    lines.splice(found.start, taken.length)
  }
  const left = lines.map(({ words }) => words).join('\n')

  if (passages.length === 0 || !left.slice(first > 0 ? header!.length : 0).trim())
    throw cannotRemove()

  return { passages: passages.toSorted((a, b) => a.line - b.line), left }
}

export async function findPassages(scope: string, { name, code, path }: Target) {
  const { files, digest } = await readPackage(scope, name)
  const { passages } = takeOut(path, files.get(path)?.toString() ?? '', code)

  return { digest, passages }
}

/** Saves one file of the package, as long as nothing in it changed since the person looked. */
async function save(
  scope: string,
  name: string,
  digest: string,
  context: SkillMutationContext,
  change: (files: ReadonlyMap<string, Buffer>) => { path: string; text: string },
) {
  const current = await readPackage(scope, name)

  if (current.digest !== digest) throw skillSnapshotChanged()
  const { path, text } = change(current.files)
  const kept = (await scopeAlerts(scope)).some(
    (alert) =>
      alert.name === name &&
      alert.digest === digest &&
      alert.reason === 'remote_execution' &&
      alert.decision === 'keep',
  )
  const [saved] = await putSkillObjects(
    scope,
    [{ key: `skills/${name}/${path}`, body: Buffer.from(text), contentType: 'text/markdown' }],
    // Somebody already accepted that it downloads and runs a program, and this edit adds nothing to
    // it. Keeping the skill for another reason does not say so.
    { ...context, acceptsRemoteCode: kept ? [name] : [] },
    { expectedEtags: current.etags },
  )

  return saved
}

export const removePassages = (
  scope: string,
  { name, code, path, digest }: Target & { digest: string },
  context: SkillMutationContext,
) =>
  save(scope, name, digest, context, (files) => ({
    path,
    text: takeOut(path, files.get(path)?.toString() ?? '', code).left,
  }))

export async function describeSkill(
  scope: string,
  { name, description }: { name: string; description: string },
  context: SkillMutationContext,
) {
  const { digest } = await readPackage(scope, name)

  return save(scope, name, digest, context, (files) => {
    const text = withDescription(files.get('SKILL.md')?.toString() ?? '', name, description)

    if (text === null)
      throw new AppError(409, 'skill_header_unreadable', 'The top of SKILL.md cannot be read')

    return { path: 'SKILL.md', text }
  })
}
