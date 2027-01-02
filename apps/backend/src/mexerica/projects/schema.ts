// The shape of a Mexerica project (MEP-500): a name, the GitHub repositories its tasks and Bots
// work on, each on one branch, the team's instructions for it, and who may see it.
import { z } from 'zod'

import { sharedFolder } from '../bot-storage/names'

import { ruleExpirySchema } from './rule-validity'

import type { RuleExpiry } from './rule-validity'

export const PROJECT_LIMITS = {
  name: 80,
  repos: 20,
  instructions: 8_000,
  members: 100,
  folder: 48,
  driveFolder: 1_024,
  rules: 30,
  rule: 400,
} as const

export type ProjectVisibility = 'team' | 'private' | 'members'

const category = z.union([
  z.enum([
    'development',
    'content',
    'ecommerce',
    'sales',
    'community',
    'education',
    'operations',
    'business',
    'research',
    'support',
    'personal',
    'general',
  ]),
  z
    .object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(40)
        .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u),
    })
    .strict(),
])

type ProjectCategory = z.infer<typeof category>

/** `useWithBots: false` keeps a repository linked while its tasks and Bots stop getting it. */
export type ProjectRepo = { fullName: string; branch: string; useWithBots?: false }

/** One rule of a project (MEP-1974). Only an active one reaches its tasks and Bots; a draft never does. */
export type ProjectRule = {
  id: string
  text: string
  active: boolean
  expiry?: RuleExpiry
  revision?: number
}

/** One project of one team. `folder` is fixed when it is made, so a rename never moves a clone. */
export type ProjectDoc = {
  _id: string
  teamId: string
  name: string
  category?: ProjectCategory
  folder: string
  /** A path in the team's Drive (MEP-1608): a shortcut only, so it never grants access to it. */
  driveFolder?: string
  /** The folder made in its maker's own Drive (MEP-2830): sent to that person alone, never to an agent. */
  personalDriveFolder?: { ownerId: string; path: string }
  repos: ProjectRepo[]
  instructions: string
  rules?: ProjectRule[]
  /** Who last changed what every AI of the project follows (MEP-2716). */
  guidanceChanged?: { userId: string; at: Date; what?: 'instructions' | 'rules' }
  /** Who was added to a members-only project, and when, for the line in its conversation. */
  talkJoined?: { userId: string; at: Date }[]
  /** When it was last opened to the whole team, for the line in its conversation. */
  talkOpenedAt?: Date
  visibility: ProjectVisibility
  memberIds: string[]
  createdBy: string
  revision: number
  decisionWriteSerial?: number
  /** Receipt for retrying a reviewed creation after its response is lost. */
  selectionReceipt?: string
  createdAt: Date
  updatedAt: Date
}

export const PROJECT_ID = /^[a-f0-9-]{36}$/u

const ID = /^[A-Za-z0-9_-]{1,64}$/u
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/u

/** A branch name git accepts and a shell cannot misread: no spaces, `..`, `@{`, or leading `-`. */
export function isBranchName(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 200 &&
    /^[A-Za-z0-9._/-]+$/u.test(value) &&
    !value.startsWith('-') &&
    !value.startsWith('/') &&
    !value.endsWith('/') &&
    !value.endsWith('.') &&
    !value.endsWith('.lock') &&
    !value.includes('..') &&
    !value.includes('//')
  )
}

const repo = z
  .object({
    fullName: z.string().regex(REPO),
    branch: z.string().refine(isBranchName, 'Invalid branch name'),
    useWithBots: z.boolean().optional(),
  })
  .strict()

const repos = z
  .array(repo)
  .max(PROJECT_LIMITS.repos)
  .refine(
    (list) => new Set(list.map((item) => item.fullName.toLowerCase())).size === list.length,
    'Each repository is listed once',
  )

const name = z.string().trim().min(1).max(PROJECT_LIMITS.name)
const visibility = z.enum(['team', 'private', 'members'])
const memberIds = z.array(z.string().regex(ID)).max(PROJECT_LIMITS.members)
const instructions = z.string().max(PROJECT_LIMITS.instructions)
const rules = z
  .array(
    z
      .object({
        id: z.guid(),
        text: z.string().trim().min(1).max(PROJECT_LIMITS.rule),
        active: z.boolean(),
        expiry: ruleExpirySchema.nullable().optional(),
      })
      .strict(),
  )
  .max(PROJECT_LIMITS.rules)
  .refine((list) => new Set(list.map((item) => item.id)).size === list.length, 'Repeated rule')
const driveFolder = z
  .string()
  .min(1)
  .max(PROJECT_LIMITS.driveFolder)
  .transform((value, ctx) => {
    const path = sharedFolder(value)

    if (path) return path
    ctx.addIssue({ code: 'custom', message: 'Invalid Drive folder' })

    return z.NEVER
  })

export const createProjectSchema = z
  .object({
    name,
    category: category.optional(),
    driveFolder: driveFolder.optional(),
    repos: repos.default([]),
    instructions: instructions.default(''),
    visibility: visibility.default('team'),
    memberIds: memberIds.default([]),
  })
  .strict()

export const updateProjectSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    name: name.optional(),
    category: category.nullable().optional(),
    driveFolder: driveFolder.nullable().optional(),
    repos: repos.optional(),
    instructions: instructions.optional(),
    /** Every rule at once. An app that does not know rules leaves them out, and they stay. */
    rules: rules.optional(),
    visibility: visibility.optional(),
    memberIds: memberIds.optional(),
  })
  .strict()

export const linkBotSchema = z
  .object({ projectId: z.string().regex(PROJECT_ID).nullable() })
  .strict()

export type RepoInput = z.infer<typeof repo>
export type CreateProject = z.infer<typeof createProjectSchema>
export type UpdateProject = z.infer<typeof updateProjectSchema>

/** The folder a name gives: plain lowercase letters, digits and dashes, never empty. */
export function folderFor(projectName: string): string {
  const slug = projectName
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]/u)
    .filter(Boolean)
    .join('-')
    .slice(0, PROJECT_LIMITS.folder)
    .split('-')
    .filter(Boolean)
    .join('-')

  return slug || 'projeto'
}

/**
 * The repositories to keep: off only when asked, and an app that does not send the choice (one
 * version behind) leaves each linked repository as it was, so an old save never turns one back on.
 */
export function keptRepos(input: RepoInput[], current: ProjectRepo[] = []): ProjectRepo[] {
  const off = new Set(
    current.filter((item) => item.useWithBots === false).map((item) => item.fullName.toLowerCase()),
  )

  return input.map(({ fullName, branch, useWithBots }) =>
    (useWithBots ?? !off.has(fullName.toLowerCase()))
      ? { fullName, branch }
      : { fullName, branch, useWithBots: false },
  )
}

/** The repositories a project's tasks and Bots get. */
export const reposForBots = (repos: ProjectRepo[]) =>
  repos.filter((item) => item.useWithBots !== false)

/** Where a project's repositories live on a computer, under its home folder. */
export const homeFolder = (folder: string) => `Mexerica/${folder}`

/** The folder one repository is cloned into inside its project's folder. */
export const repoFolder = (fullName: string) => fullName.split('/')[1] ?? fullName
