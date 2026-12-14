import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'

import { getConversationBySessionId } from '@/lib/agent/db'
import { listSkillRecords } from '@/lib/agent/skill-store/metadata'
import { safeJoinUnder } from '@/lib/agent/skill-store/safe-path'
import { listBuiltinSkillNames, MAX_SKILL_TEXT_BYTES } from '@/lib/agent/skill-store/service'
import { readScopeManifest, syncScope } from '@/lib/agent/skill-store/sync'
import { byCodeUnit } from '@/lib/agent/sort-order'
import { requireScopeAccess } from '@/lib/agent/tools-team-skills-access'
import { hiddenSkills } from '@/lib/claude-code-preview/hidden-skills'
import { findSecrets } from '@/lib/secrets/scan'
import { offersSkillFile } from '@/mexerica/withheld-skills'

import type { SkillRecord } from '@/lib/agent/skill-store/metadata'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

type Skill = {
  id: string
  name: string
  author: string
  hash: string
  scripts: { path: string; hash: string }[]
}
type Snapshot = { skill: Skill; text: string; scripts: Map<string, Buffer> }

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const human = /^[a-f0-9]{24}$/u
const script = /^scripts\/(?:[\w-]+\/)*[\w-]+\.(?:sh|bash|py|js|mjs|cjs|ts)$/u
const configuration = /(?:^|[/_-])(?:config|settings|credentials?|secrets?|env)(?:[./_-]|$)/iu

async function safeText(root: string, key: string, size: number) {
  if (size < 1 || size > MAX_SKILL_TEXT_BYTES) return null
  const path = safeJoinUnder(root, key)

  if ((await realpath(path)) !== path) return null
  const stat = await lstat(path)

  if (!stat.isFile() || stat.nlink !== 1 || stat.size !== size) return null
  const bytes = await readFile(path)

  if (bytes.length !== size || bytes.includes(0) || !isUtf8(bytes)) return null
  if ((await findSecrets(`${key}\n${bytes.toString('utf8')}`)).length) return null

  return bytes
}

async function readPackage(root: string, files: Record<string, { size: number }>, name: string) {
  const prefix = `skills/${name}/`
  const markdown = `${prefix}SKILL.md`
  const body = await safeText(root, markdown, files[markdown]?.size ?? 0)

  if (!body) return null
  const scripts = new Map<string, Buffer>()

  for (const key of Object.keys(files).sort(byCodeUnit)) {
    if (!key.startsWith(prefix)) continue
    const path = key.slice(prefix.length)

    if (!script.test(path) || configuration.test(path)) continue
    const content = await safeText(root, key, files[key]?.size ?? 0)

    if (content) scripts.set(path, content)
  }

  return { body, scripts }
}

function availableNames(keys: string[], excluded: Set<string>) {
  return keys.flatMap((key) => {
    const name = /^skills\/([a-zA-Z0-9][\w.-]{0,127})\/SKILL\.md$/u.exec(key)?.[1]

    if (!name || excluded.has(name) || !offersSkillFile({ relPath: name })) return []
    excluded.add(name)

    return [name]
  })
}

async function isOwner(ctx: PreviewToolContext) {
  const { userId, teamId, sessionId, conversationOwnerUserId, turnOrigin } = ctx

  if (
    !human.test(userId) ||
    !human.test(teamId) ||
    (conversationOwnerUserId !== undefined && userId !== conversationOwnerUserId) ||
    turnOrigin !== 'user' ||
    !sessionId
  )
    return false
  const conversation = await getConversationBySessionId(sessionId)

  return conversation?.userId === userId && conversation.teamId === teamId
}

function creditFor(record: SkillRecord, teamId: string, personalOwner?: string) {
  const actor = record.updatedByUserId

  if (
    record.teamId !== teamId ||
    record.status !== 'active' ||
    !actor ||
    !human.test(actor) ||
    !['desktop', 'admin', 'import'].includes(record.updatedSource)
  )
    return null
  if (personalOwner) return actor === personalOwner ? 'personal' : null
  const credit = sha(`${teamId}:${actor}`).slice(0, 16)

  return `team:${credit}`
}

async function snapshots(ctx: PreviewToolContext, requested?: string): Promise<Snapshot[]> {
  if (!(await isOwner(ctx))) return []
  const { userId, teamId } = ctx

  const excluded = new Set([...(await listBuiltinSkillNames()), ...hiddenSkills([])])
  const results: Snapshot[] = []

  for (const scope of ['personal', 'team'] as const) {
    const access = await requireScopeAccess({
      userId,
      teamId,
      ownerUserId: userId,
      scope,
      need: 'read',
    })

    if (!access.ok) return []
    const synced = await syncScope(access.scope)
    const manifest = await readScopeManifest(access.scope)

    if (manifest?.scope !== access.scope || synced.scope !== access.scope) return []
    const keys = Object.keys(manifest.objects)

    if (keys.length > 2000 || synced.totalBytes > 32 * 1024 * 1024) return []
    const names = availableNames(keys, excluded)
    const records = await listSkillRecords(access.scope, names)

    for (const record of records) {
      const { name, updatedSource, revision } = record
      const author = creditFor(record, teamId, scope === 'personal' ? userId : undefined)

      if (!author || record.scope !== access.scope || !names.includes(name)) continue
      const id = sha(JSON.stringify([teamId, userId, scope, name]))

      if (requested !== undefined && requested !== id) continue
      const contents = await readPackage(synced.cacheDir, manifest.objects, name)

      if (!contents) continue
      const { body, scripts } = contents
      const files = [...scripts].map(([path, bytes]) => ({ path, hash: sha(bytes) }))
      const hash = sha(JSON.stringify([id, author, updatedSource, revision, sha(body), files]))

      results.push({
        skill: { id, name, author, hash, scripts: files },
        text: body.toString('utf8'),
        scripts,
      })
    }
  }

  return results
}

export async function resourceSkills(ctx: PreviewToolContext): Promise<Skill[]> {
  return (await snapshots(ctx).catch(() => [])).map(({ skill }) => skill)
}

async function current(ctx: PreviewToolContext, id: string, hash: string) {
  const snapshot = (await snapshots(ctx, id).catch(() => [])).find(
    ({ skill }) => skill.id === id && skill.hash === hash,
  )

  if (!snapshot) throw new Error('skill_unavailable')

  return snapshot
}

export async function resourceSkill(
  ctx: PreviewToolContext,
  id: string,
  hash: string,
): Promise<string> {
  return (await current(ctx, id, hash)).text
}

export async function resourceScript(
  ctx: PreviewToolContext,
  id: string,
  hash: string,
  path: string,
  scriptHash: string,
): Promise<Buffer> {
  const bytes = (await current(ctx, id, hash)).scripts.get(path)

  if (!bytes || sha(bytes) !== scriptHash) throw new Error('skill_unavailable')

  return bytes
}
