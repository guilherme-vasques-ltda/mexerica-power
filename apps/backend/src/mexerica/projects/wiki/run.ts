// What one automatic Wiki run works with: the book as last saved, what its owner may read, their own
// AI, and the outer edges, gathered so tests can replace them.
import { ObjectId } from 'mongodb'

import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { getTeamMembership } from '@/lib/identity'
import { users } from '@/lib/identity/shared'
import { ownAiAnswer } from '@/mexerica/own-ai-answer'

import { canSeeProject } from '../access'
import { mongoProjectStore } from '../store'

import { livingSources, visibleWiki } from './access'
import { wikiSystem } from './ai-prompt'
import { bookFor } from './book-visibility'
import { repoAccessDetail } from './github'
import { projectBrief, projectItems } from './items'
import { branchCommit, compareCommits, repoFile, repoTree } from './repo-files'
import { RunFailure, SourcesMoved, WikiGone } from './run-errors'
import { saveBook } from './save'
import { WIKI_LIMITS } from './schema'
import { DayFull, estimateTokens, usageTokens } from './spending'
import {
  countWikiRun,
  finishWikiRun,
  getWiki,
  renewWikiLease,
  spendWikiTokens,
  tokensToday,
} from './store'
import { wikiRuntimeDeps } from './update-runtime'

import type { ProjectDoc, ProjectRepo } from '../schema'
import type { ClosedRepos } from './book-visibility'
import type { WikiItem } from './items'
import type { SaveInput } from './save'
import type { WikiBook, WikiDoc } from './schema'
import type { RepoSnapshot } from './source-data'
import type { RuntimeTarget } from './update-runtime'

/** Planning a large book in one answer takes minutes. */
const ANSWER_MS = 5 * 60_000

const connect: NonNullable<Parameters<typeof ownAiAnswer>[1]> = (endpoint) =>
  OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 15_000, promptTimeoutMs: ANSWER_MS })

async function userLanguage(userId: string): Promise<string> {
  if (!ObjectId.isValid(userId)) return 'en'
  const user = await users().findOne({ _id: new ObjectId(userId) }, { projection: { language: 1 } })

  return user?.language || 'en'
}

export const wikiRunDeps = {
  ...wikiRuntimeDeps,
  projects: mongoProjectStore,
  member: getTeamMembership,
  language: userLanguage,
  getWiki,
  living: livingSources,
  visible: visibleWiki,
  items: projectItems,
  repoAccess: repoAccessDetail,
  branchCommit,
  compare: compareCommits,
  tree: repoTree,
  repoFile,
  answer: (question: Parameters<typeof ownAiAnswer>[0]) => ownAiAnswer(question, connect),
  renew: renewWikiLease,
  count: countWikiRun,
  spend: spendWikiTokens,
  save: saveBook,
  finish: finishWikiRun,
  now: () => new Date(),
}
export type WikiRunDeps = typeof wikiRunDeps

export type WikiRun = {
  deps: WikiRunDeps
  project: ProjectDoc
  /** Whose AI and eyes this run has, from start to end. */
  owner: string
  /** The book as last saved by this run. */
  wiki: WikiDoc
  /** The project's repositories the owner of the update can read. */
  repos: ProjectRepo[]
  closed: ClosedRepos
  items: WikiItem[]
  brief: string
  locale: string
  /** Repositories GitHub did not answer about; they stay for the next run. */
  unread: number
  /** The book the owner sees, or the part of it a request of that signature may carry. */
  view: (signature?: string) => Promise<WikiBook>
  snapshot: (repo: ProjectRepo) => Promise<(RepoSnapshot & { etag?: string }) | null>
  /**
   * Stops the run when its owner no longer has what it started with, and reads the rest again. A
   * note, document or Work that was forgotten or closed since leaves `items` and the book that
   * `view` shows, and an edited one is carried as it is now.
   */
  check: () => Promise<void>
  ask: (text: string) => Promise<string>
  save: (input: Pick<SaveInput, 'apply' | 'draft'>) => Promise<void>
  /** Tokens spent so far, unless some answer came without its usage. */
  tokens: () => number | undefined
}

/**
 * The repositories the owner of the update can read, which are the only ones their AI gets, and the
 * ones not everyone on the project can.
 */
export async function readable(deps: WikiRunDeps, project: ProjectDoc, owner: string) {
  const rows = await Promise.all(
    project.repos.map(async (repo) => ({
      repo,
      ...(await deps.repoAccess(project.teamId, repo.fullName, owner)),
    })),
  )

  return {
    repos: rows.filter((row) => row.visible).map((row) => row.repo),
    closed: new Set(
      rows.filter((row) => !row.isPublic).map((row) => row.repo.fullName.toLowerCase()),
    ),
    unread: rows.filter((row) => !row.known).length,
  }
}

export const ownerSees = async (deps: WikiRunDeps, project: ProjectDoc, owner: string) =>
  Boolean(owner) &&
  canSeeProject(project, owner) &&
  Boolean(await deps.member(owner, project.teamId))

export function startRun(input: {
  deps: WikiRunDeps
  project: ProjectDoc
  owner: string
  wiki: WikiDoc
  leaseId: string
  repos: ProjectRepo[]
  closed: ClosedRepos
  items: WikiItem[]
  brief: string
  locale: string
  unread: number
  reasons: string[]
  target: Extract<RuntimeTarget, { kind: 'target' }>
}): WikiRun {
  const { deps, project, target, leaseId, reasons, ...known } = input
  const { teamId, _id: projectId } = project
  const system = wikiSystem(input.locale)
  const snapshots = new Map<string, ReturnType<WikiRun['snapshot']>>()
  /** The book as the owner saw it at the last check or save: what requests are put together from. */
  let seen: WikiBook | undefined
  const see = async () => {
    seen ??= await deps.visible(run.project, run.owner, run.wiki)

    return seen
  }
  const carried = async () =>
    JSON.stringify([run.brief, run.items.map((item) => item.text), await see()])
  let asked = 0
  let spent: number | undefined = 0

  const run: WikiRun = {
    deps,
    project,
    ...known,
    view: async (signature) => {
      const book = await see()

      return signature === undefined ? book : bookFor(book, signature, run.closed)
    },
    snapshot: (repo) => {
      const found = snapshots.get(repo.fullName) ?? load(repo)

      snapshots.set(repo.fullName, found)

      return found
    },
    check: async () => {
      const live = await deps.projects.get(teamId, projectId)

      if (!live || !(await deps.renew(teamId, projectId, leaseId, deps.now()))) throw new WikiGone()
      if (!(await ownerSees(deps, live, run.owner))) throw new RunFailure('owner_unavailable')
      const { repos, closed } = await readable(deps, live, run.owner)
      const same = ({ fullName }: ProjectRepo) =>
        repos.some((repo) => repo.fullName === fullName) &&
        closed.has(fullName.toLowerCase()) === run.closed.has(fullName.toLowerCase())

      if (!run.repos.every(same)) throw new RunFailure('repo_unavailable', true)
      const wiki = await deps.getWiki(teamId, projectId)

      if (!wiki) throw new WikiGone()
      run.wiki = wiki
      run.project = live
      run.brief = projectBrief(live)
      seen = undefined
      if (!run.items.length) return
      const now = new Map((await deps.items(live, run.owner)).map((item) => [item.key, item.text]))

      // The time stays, so the next run still sees that an item changed during this one.
      run.items = run.items.flatMap((item) => {
        const text = now.get(item.key)

        return text === undefined ? [] : [{ ...item, text }]
      })
    },
    ask: async (text) => {
      // Asked again each time: a run lasts minutes, and turning the Wiki off or leaving ends it.
      const before = await carried()

      await run.check()
      if ((await carried()) !== before) throw new SourcesMoved()
      // Writing the book the first time is outside the daily limits.
      const updating = run.wiki.revision > 0

      if (
        updating &&
        tokensToday(run.wiki, deps.now()) + estimateTokens(system, text) > WIKI_LIMITS.dayTokens
      )
        throw new DayFull()
      if (!asked && updating) await deps.count(teamId, projectId, deps.now())
      asked += 1
      let usage: unknown
      let reply: string | undefined

      try {
        reply = await deps.answer({
          provider: target.provider,
          endpoint: target.endpoint,
          system,
          text,
          ...(target.model ? { model: target.model } : {}),
          scope: { teamId, sessionId: `project-wiki:${projectId}` },
          onUsage: (report) => {
            usage = report.usage
          },
          maxChars: 300_000,
          timeoutMs: ANSWER_MS,
          signal: new AbortController().signal,
        })
      } finally {
        // An answer that failed was spent all the same.
        if (updating) {
          const tokens = usageTokens(usage) || estimateTokens(system, text, reply ?? '')
          const runs = await deps.spend(teamId, projectId, deps.now(), tokens)

          if (runs) run.wiki = { ...run.wiki, runs }
        }
      }
      const tokens = usageTokens(usage)

      spent = spent === undefined || tokens === undefined ? undefined : spent + tokens
      if (!reply) throw new RunFailure('ai_failed', true)

      return reply
    },
    save: async ({ apply, draft }) => {
      if (!(await deps.projects.get(teamId, projectId))) throw new WikiGone()
      const saved = await deps.save({
        teamId,
        projectId,
        now: deps.now(),
        when: { lease: leaseId },
        author: 'auto',
        reasons,
        ...(draft ? { draft } : {}),
        apply,
      })

      if (!saved.ok) throw new WikiGone()
      run.wiki = saved.doc
      seen = undefined
    },
    tokens: () => spent,
  }

  async function load({ fullName, branch }: ProjectRepo) {
    const commit = await deps.branchCommit(teamId, fullName, branch)

    if (!commit) throw new RunFailure('repo_unavailable', true)
    const { sha, etag } = commit

    if (!sha) return null

    return {
      repo: fullName,
      sha,
      ...(etag ? { etag } : {}),
      files: await deps.tree(teamId, fullName, sha),
      read: (path: string, maxBytes: number) =>
        deps.repoFile(teamId, fullName, path, sha, maxBytes),
    }
  }

  return run
}
