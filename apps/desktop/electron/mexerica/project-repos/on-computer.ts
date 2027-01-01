// The repositories of a project on this computer, as the signed-in account: located by the person
// (MEP-2839) or found by the app (MEP-2944). One change at a time, each on the list the last one left.
import { realpath } from 'node:fs/promises'
import path from 'node:path'

import { agentAccount, AtlasHttpError, callJson } from '../../agent/http.ts'
import { readDeviceIdentity } from '../../main/device-identity.ts'
import { folderIdentity } from '../../project-workspaces/paths.ts'
import { cloneStates, startClone } from '../project-clone/clone.ts'
import { defaultProjectFolder, ownerRef } from '../project-folders-core.ts'
import {
  appData,
  finds,
  keyFor,
  picked,
  pickFolder,
  projectIdOf,
} from '../project-folders-store.ts'

import { chooseFound, findFolders, standingLinks } from './find.ts'
import { folderName } from './linked.ts'
import { runRepoLink } from './operations.ts'

import type { FoundFolders, FoundOperation } from '../../../shared/mexerica/project-found.ts'
import type { SignedIn } from '../../account-request.ts'
import type { CloneContext, CloneInput } from '../project-clone/clone.ts'
import type { FindDeps, FindProject } from './find.ts'
import type { LinkedRepo } from './linked.ts'
import type { LinkDeps, LinkOperation } from './operations.ts'

/** The person's projects, as the server lists them. */
type Projects = (teamId: string, account: SignedIn, timeout?: number) => Promise<FindProject[]>
/** What the project's folders answer, given by the file that keeps them. */
type Folders = Pick<LinkDeps, 'localFolder' | 'look'> & { projects: Projects }

const links = {
  read: () => picked().read().repos ?? [],
  write: (repos: LinkedRepo[]) =>
    picked().update((data) => {
      data.repos = repos
    }),
}

let last: Promise<unknown> = Promise.resolve()

function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  const next = last.then(run, run)

  last = next.catch(() => undefined)

  return next
}

/** One repository of a project: the folder the person already has for it, picked or let go. */
export async function linkRepo(
  teamId: string,
  op: LinkOperation,
  { projects, ...folders }: Folders,
) {
  const account = await agentAccount()
  const { owner } = await keyFor(teamId, projectIdOf(op.projectId))

  return oneAtATime(() =>
    runRepoLink(teamId, op, {
      ...folders,
      owner,
      project: async () =>
        (await projects(teamId, account)).find((item) => item.id === op.projectId) ?? null,
      appData: appData(),
      pick: pickFolder,
      links,
      finds: finds(),
    }),
  )
}

async function findDeps(teamId: string, projectId: string, folders: Folders): Promise<FindDeps> {
  const account = await agentAccount()
  const { owner } = await keyFor(teamId, projectId)
  const { deviceId } = readDeviceIdentity()

  return {
    userId: account.userId ?? '',
    owner,
    appData: appData(),
    projects: () => folders.projects(teamId, account),
    localFolder: folders.localFolder,
    roots: (projects) => [
      ...picked()
        .read()
        .folders.map((item) => item.path),
      ...projects.map((item) => defaultProjectFolder(item.folder)),
    ],
    apart: async (id) => {
      const route = `/teams/${encodeURIComponent(teamId)}/mexerica-projects/${id}/reserved-folders/${encodeURIComponent(deviceId)}`
      const { apart } = await callJson<{ apart: string[] }>(
        'GET',
        route,
        undefined,
        15_000,
        account,
      )

      if (!Array.isArray(apart)) throw new Error('Unexpected folders')

      return apart
    },
    cloning: (id) =>
      cloneStates(account, teamId, id).flatMap((item) =>
        item.state === 'cloning' ? [item.fullName] : [],
      ),
    links,
    finds: finds(),
  }
}

/** Finding, choosing among several, or saying no to them all. */
export async function runFound(teamId: string, op: FoundOperation, folders: Folders) {
  const projectId = projectIdOf(op.projectId)
  const deps = await findDeps(teamId, projectId, folders)

  if (op.kind === 'declineFound') {
    finds().decline({ owner: deps.owner, teamId, projectId, fullName: op.fullName })

    return true
  }
  if (op.kind === 'useFound') return oneAtATime(() => chooseFound(teamId, op, deps))
  try {
    return await oneAtATime(() => findFolders(teamId, projectId, deps))
  } catch (error) {
    // A server from before this cannot say where the reserved Bots work: nothing is linked.
    if (error instanceof AtlasHttpError && error.status === 404)
      return { linked: [], choices: [] } satisfies FoundFolders
    throw error
  }
}

const keyOf = (item: LinkedRepo) =>
  [item.owner, item.teamId, item.projectId, item.fullName.toLowerCase()].join('\0')

/**
 * Before a message: which links the Agents may use. Nothing to ask while the app linked none by itself;
 * else the server says whether each project is still its person's alone.
 */
export function linksForMessage(
  signedIn: { api: string; userId: string } | undefined,
  projectsOf: Projects,
) {
  const auto = links.read().filter((item) => item.auto)

  if (auto.length === 0) return undefined

  return async () => {
    const allowed = new Set<string>()

    if (signedIn) {
      const account = await agentAccount()
      const owner = ownerRef(signedIn.api, signedIn.userId)
      const teams = new Set(auto.flatMap((item) => (item.owner === owner ? [item.teamId] : [])))

      await Promise.all(
        [...teams].map(async (teamId) => {
          const projects = await projectsOf(teamId, account, 3_000)
          const ofTeam = {
            read: () => links.read().filter((item) => item.teamId === teamId),
            write: (repos: LinkedRepo[]) =>
              links.write([...links.read().filter((item) => item.teamId !== teamId), ...repos]),
          }
          const stands = await standingLinks(projects, {
            userId: signedIn.userId,
            owner,
            links: ofTeam,
          })

          for (const item of ofTeam.read()) if (stands(item)) allowed.add(keyOf(item))
        }),
      )
    }

    return (item: LinkedRepo) => !item.auto || allowed.has(keyOf(item))
  }
}

/** Clones a repository, and writes it down once it is whole and where it was meant to be. */
export const cloneHere = async (teamId: string, input: CloneInput, ctx: CloneContext) => {
  const { owner } = await keyFor(teamId, projectIdOf(input.projectId))

  return startClone(teamId, input, {
    ...ctx,
    report: async () => {
      const fullName = String(input.fullName)
      const folder = await folderIdentity(
        path.join(await realpath(ctx.root), folderName(fullName)),
      ).catch(() => undefined)

      if (folder?.path === path.join(await realpath(ctx.root), folderName(fullName)))
        finds().cloned({ owner, teamId, fullName, ...folder })
      await ctx.report?.()
    },
  })
}
