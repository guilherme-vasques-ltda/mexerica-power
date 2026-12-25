import { promises as fs } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  flattenSkillPackages,
  groupSkillFiles,
  SKILL_MERGE_FORMAT,
} from '@/mexerica/skill-validation/delivery'
import { skillPackageDigest, SKILL_SCAN_POLICY } from '@/mexerica/skill-validation/scan'

import { safeJoinUnder } from './safe-path'

const CODE_SKILLS_DIRECTORY = fileURLToPath(new URL('../builtin-skills/skills', import.meta.url))
const MERGE_FINGERPRINT_FILE = '.merge-fingerprint'

export function getBuiltinSkillsDirectory(): string {
  return CODE_SKILLS_DIRECTORY
}

export async function collectSkillFiles(
  dir: string,
  relDir = '',
  out: { relPath: string; content: Buffer }[] = [],
): Promise<{ relPath: string; content: Buffer }[]> {
  let entries: import('node:fs').Dirent[]

  try {
    entries = await fs.readdir(path.join(dir, relDir), { withFileTypes: true })
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return out
    throw err
  }

  for (const entry of entries) {
    if (entry.name === '.DS_Store' || entry.name === MERGE_FINGERPRINT_FILE) continue
    const relPath = path.join(relDir, entry.name)
    const absPath = path.join(dir, relPath)

    if (entry.isDirectory()) {
      await collectSkillFiles(dir, relPath, out)
    } else if (entry.isFile()) {
      out.push({
        relPath: relPath.split(path.sep).join(path.posix.sep),
        content: await fs.readFile(absPath),
      })
    }
  }

  return out
}

export async function collectApprovedSkillFiles(directory: string) {
  if (directory === CODE_SKILLS_DIRECTORY) return collectSkillFiles(directory)
  try {
    const file = safeJoinUnder(directory, MERGE_FINGERPRINT_FILE)
    const raw = await fs.readFile(file, 'utf8')
    const receipt = JSON.parse(raw) as {
      version?: number
      policy?: number
      packages?: [string, string][]
    }

    if (
      receipt.version !== SKILL_MERGE_FORMAT ||
      receipt.policy !== SKILL_SCAN_POLICY ||
      !Array.isArray(receipt.packages)
    )
      return []
    const expected = new Map(receipt.packages)
    const groups = groupSkillFiles(await collectSkillFiles(directory))

    if ((await fs.readFile(file, 'utf8')) !== raw) return []
    for (const [name, files] of groups)
      if (expected.get(name) !== skillPackageDigest(files)) groups.delete(name)

    return flattenSkillPackages(groups)
  } catch {
    return []
  }
}
