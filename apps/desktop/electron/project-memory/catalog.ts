// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

import { rankLocal } from './hybrid.ts'
import { overview, projectContext, usefulRequest } from './recall.ts'
import { projectSettings, remember } from './settings.ts'
import { digest } from './sources-git.ts'
import { scanProjectSources } from './sources.ts'

import type { ProjectEncoder } from './hybrid.ts'
import type { Evidence, Overview } from './recall.ts'
import type { ProjectSource } from './sources.ts'
import type {
  MemoryProject,
  ProjectCommand,
  ProjectResult,
} from '../../src/mexerica/project-memory/contract.ts'

type Root = { identity: string; repositoryId?: string; branch?: string | null; overview?: Overview }
type Record = { project: MemoryProject; roots: Root[] }
type Owner = { api: string; userId: string; teamId: string }
export type Scope = Owner & { signal: AbortSignal }

function scopeKey(scope: Owner) {
  if (!scope.api || !scope.userId || !/^[\w-]{1,128}$/.test(scope.teamId))
    throw new Error('Invalid project owner')

  return digest(JSON.stringify([scope.api, scope.userId, scope.teamId]))
}

async function identity(folder: string) {
  if (!path.isAbsolute(folder)) throw new Error('Invalid project path')
  const stat = await lstat(folder, { bigint: true })

  if (!stat.isDirectory()) throw new Error('Invalid project folder')

  return digest([await realpath(folder), stat.dev, stat.ino, stat.birthtimeNs].join('\0'))
}

type Change = Exclude<ProjectCommand, { kind: 'list' | 'pick' | 'sync' }>
type Inspect = NonNullable<ProjectResult['sources']>[number]

/** Only the main process can mint grants, directly from a native folder picker.
 * Files contain project settings and derived synopses, never source documents. */
export class ProjectCatalog {
  private readonly dir: string
  private readonly picked = new Map<
    string,
    { expires: number; identity: string; signal: AbortSignal }
  >()
  constructor(dir: string) {
    this.dir = dir
  }

  private file(scope: Scope) {
    scope.signal.throwIfAborted()

    return path.join(this.dir, `${scopeKey(scope)}.json`)
  }
  private read(scope: Scope): Record[] {
    const file = this.file(scope)

    if (!existsSync(file)) return []

    return JSON.parse(readFileSync(file, 'utf8')) as Record[]
  }
  // Serialize the short read/compare/replace section in the desktop main process.
  private commit(scope: Scope, records: Record[]) {
    const file = this.file(scope)

    mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const temporary = `${file}.${randomUUID()}`

    writeFileSync(temporary, JSON.stringify(records), { flag: 'wx', mode: 0o600 })
    renameSync(temporary, file)
  }
  list(scope: Scope) {
    return this.read(scope).map(({ project }) => project)
  }

  async authorizePicked(scope: Scope, folders: string[]) {
    for (const [key, grant] of this.picked)
      if (grant.expires < Date.now() || grant.signal.aborted) this.picked.delete(key)
    for (const folder of folders.slice(0, 8)) {
      const key = scopeKey(scope) + folder

      this.picked.set(key, {
        identity: await identity(folder),
        expires: Date.now() + 30 * 60_000,
        signal: scope.signal,
      })
    }
    scope.signal.throwIfAborted()
  }

  private prepare(
    scope: Scope,
    draft: MemoryProject,
    old: Record | undefined,
    records: Record[],
  ): Record {
    if (!old && records.length >= 100) throw new Error('Too many projects')
    const project = projectSettings(draft, old?.project)
    const { folders, enabled } = project
    const roots = folders.map((folder) => {
      if (
        typeof folder !== 'string' ||
        !path.isAbsolute(folder) ||
        folder.length > 4096 ||
        records.some((row) => row !== old && row.project.folders.includes(folder))
      )
        throw new Error('Invalid folder')
      const previous = old?.roots[old.project.folders.indexOf(folder)]

      if (previous) return enabled ? previous : { identity: previous.identity }
      const grant = this.picked.get(scopeKey(scope) + folder)

      if (grant?.signal !== scope.signal || grant.expires < Date.now())
        throw new Error('Choose the folder again')

      return { identity: grant.identity }
    })

    if (
      new Set(roots.map((r) => r.identity)).size !== roots.length ||
      records.some(
        (row) =>
          row !== old && row.roots.some((root) => roots.some((r) => root.identity === r.identity)),
      )
    )
      throw new Error('Duplicate project folder')

    return { project, roots }
  }

  async change(scope: Scope, cmd: Change): Promise<ProjectResult> {
    const rows = this.read(scope)
    const target = cmd.kind === 'save' ? cmd.project : cmd
    const old = rows.find(({ project }) => project.id === target.id)

    if (
      (!old && (cmd.kind !== 'save' || target.id !== '' || target.revision !== '')) ||
      (old && old.project.revision !== target.revision)
    )
      return { projects: this.list(scope), conflict: true }
    if (cmd.kind === 'remember' && old) {
      if (!remember(old.project, cmd)) return { projects: this.list(scope), sensitive: true }
      this.commit(scope, rows)
    } else if (cmd.kind === 'remove')
      this.commit(
        scope,
        rows.filter((row) => row !== old),
      )
    else if (cmd.kind === 'save') {
      const next = this.prepare(scope, cmd.project, old, rows)

      this.commit(scope, [...rows.filter((row) => row !== old), next])
      for (const folder of next.project.folders) this.picked.delete(scopeKey(scope) + folder)
      if (next.project.enabled) await this.scan(scope, next)
    } else if (cmd.kind === 'inspect' && old?.project.enabled) {
      const result = await this.scan(scope, old)

      return { projects: this.list(scope), sources: result?.sources, conflict: !result }
    }

    return { projects: this.list(scope) }
  }

  private async scan(scope: Scope, row: Record, active?: string) {
    const { project, roots } = row
    const sources: Inspect[] = []
    const evidence: Evidence[] = []
    const paths = project.folders
    const current = active ? paths.indexOf(active) : -1
    const snapshots = await Promise.all(
      paths.map(async (folder, i) => {
        try {
          if ((await identity(folder)) !== roots[i].identity) return
          const scan = await scanProjectSources(folder)

          if (roots[i].repositoryId && roots[i].repositoryId !== scan.repositoryId) return

          return scan
        } catch {
          return
        }
      }),
    )

    for (const [i, snapshot] of snapshots.entries()) {
      const folder = paths[i]
      const root = roots[i]

      if (!snapshot) {
        delete root.overview
        sources.push({ folder, branch: null, files: [], limited: true, summary: '' })
        continue
      }
      const { repositoryId, branch, head } = snapshot

      if (!root.repositoryId) {
        root.repositoryId = repositoryId
        root.branch = branch
      }
      const baseline = branch === root.branch && (branch !== null || !head)
      // Only committed facts on the registered branch travel to other folders.
      const shared = snapshot.sources.filter((file) => baseline && file.committed !== false)

      root.overview = overview(shared, root.overview)
      sources.push({
        folder,
        branch,
        files: snapshot.sources.map((f) => f.path),
        limited: snapshot.truncated,
        summary: root.overview.summary,
      })
      if (current === i)
        evidence.unshift({
          folder,
          branch,
          head,
          files: snapshot.sources,
          overview: overview(snapshot.sources, root.overview),
        })
      else if (baseline && snapshots[current]?.repositoryId !== repositoryId)
        evidence.push({ folder, branch, head, files: shared, overview: root.overview })
    }
    const records = this.read(scope)
    const live = records.find((r) => r.project.id === project.id)

    if (live?.project.revision !== project.revision) return
    if (JSON.stringify(live.roots) !== JSON.stringify(roots)) {
      live.roots = roots
      this.commit(scope, records)
    }

    return { sources, evidence }
  }

  async recall(
    scope: Scope,
    folder: string,
    query: string,
    readDrive: (p: MemoryProject) => Promise<ProjectSource[]>,
    encoder?: ProjectEncoder,
  ) {
    if (!usefulRequest(query)) return
    const row = this.read(scope).find(
      ({ project }) => project.enabled && project.folders.includes(folder),
    )

    if (!row) return
    const { project } = row
    const snapshot = await this.scan(scope, row, folder)

    if (snapshot?.evidence[0]?.folder !== folder) return
    const [drive, local] = await Promise.all([
      readDrive(project),
      rankLocal(project, query, snapshot.evidence, encoder),
    ])

    if (!this.list(scope).some((p) => p.id === project.id && p.revision === project.revision))
      return

    return projectContext(project, query, snapshot.evidence, drive, local)
  }
}
