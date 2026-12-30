// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHash } from 'node:crypto'

import { skillRevision } from '../../../apps/backend/src/mexerica/skill-approval/policy.ts'

const digest = (text) => createHash('sha256').update(text).digest('hex')
const scope = ({ account, skill, origin }) => JSON.stringify([account, skill, origin])

function filesOf(version) {
  const files = new Map()

  for (const { path, text } of version.files) {
    if (
      typeof text !== 'string' ||
      !path.endsWith('.md') ||
      path.includes('\\') ||
      path.split('/').some((part) => !part || part === '.' || part === '..') ||
      files.has(path)
    )
      throw new Error('Candidate has an invalid or repeated document path')
    files.set(path, digest(text))
  }
  if (!files.has('SKILL.md')) throw new Error('A skill candidate must include SKILL.md')

  return files
}

const versionRevision = (version, files = filesOf(version)) =>
  skillRevision({
    ...Object.fromEntries(files),
    $source: scope(version),
    $version: version.version,
  })

export function proposeSkill(current, candidate) {
  if (scope(current) !== scope(candidate))
    throw new Error('Candidate is for a different skill source')
  const before = filesOf(current)
  const after = filesOf(candidate)
  const changes = []

  for (const path of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    if (before.get(path) === after.get(path)) continue
    const change = !before.has(path) ? 'added' : !after.has(path) ? 'removed' : 'changed'

    changes.push({ path, change })
  }
  const baseRevision = versionRevision(current, before)
  const candidateRevision = versionRevision(candidate, after)

  return {
    baseRevision,
    candidateRevision,
    reviewRevision: skillRevision({ baseRevision, candidateRevision }),
    changes,
    candidate: structuredClone(candidate),
  }
}

export function reviewSkill(current, proposal, { revision, decision }) {
  if (versionRevision(current) !== proposal.baseRevision) return { status: 'stale', current }
  const confirmed = proposeSkill(current, proposal.candidate)

  if (confirmed.reviewRevision !== revision || proposal.reviewRevision !== revision)
    return { status: 'stale', current }
  if (decision === 'reject') return { status: 'rejected', current }
  if (decision !== 'approve') return { status: 'pending', current }

  return { status: 'approved', preview: confirmed.candidate, current }
}
