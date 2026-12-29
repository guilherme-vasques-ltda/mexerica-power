import { z } from 'zod'

import { logError } from '@/lib/observability'

import { missingProviders } from './model'

import type { PackageContext, PackageDeps } from './context'

export const packageKey = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
  .max(64)
const version = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/u)
  .max(64)

export const requiredMethodShape = z
  .object({
    packageId: packageKey,
    skill: packageKey,
    skillVersion: version.optional(),
    revision: z.number().int().positive().optional(),
    accounts: z
      .array(
        z
          .object({
            provider: packageKey,
            account: z.string().trim().min(1).max(160),
          })
          .strict(),
      )
      .max(8)
      .optional(),
  })
  .strict()
  .describe(
    'Only when the owner requires a package skill. Name the exact package and skill key. Pass a version or account only when the owner requires it. Never guess an account.',
  )

export type RequiredMethod = z.infer<typeof requiredMethodShape>
export type MethodPin = {
  revision: number
  packageVersion: string
  skillVersion: string
  accounts?: (string | null)[]
}
export type MethodAccount = { provider: string; id: string; labels: string[] }
export type MethodProblem =
  | { kind: 'package_missing' | 'skill_missing' | 'unavailable' }
  | { kind: 'method_changed'; current: MethodPin }
  | { kind: 'connection_missing'; missing: string[] }
export type MethodCheck = { pin?: MethodPin; problem?: MethodProblem }
export type MethodTarget = { botId: string; teamId: string; userId: string }

function readPin(context: PackageContext, key: string) {
  const skill = context.installed.skills.find((item) => item.key === key)

  if (!skill?.files.some((file) => file.path === 'SKILL.md')) return null

  return {
    skill,
    pin: {
      revision: context.installed.revision,
      packageVersion: context.installed.version,
      skillVersion: skill.version,
    },
  }
}

export async function inspectMethod(target: MethodTarget, skill: string, deps?: PackageDeps) {
  const { readPackage } = await import('./context')
  const context = await readPackage(target.botId, target.teamId, deps)

  if (context?.owner.ownerId !== target.userId || context.owner.botId !== target.botId) return null
  const found = readPin(context, skill)

  return found ? { packageId: context.installed.packageId, skill, ...found.pin } : null
}

export async function checkRequiredMethod(
  target: MethodTarget,
  method: RequiredMethod,
  expected?: MethodPin,
  deps?: PackageDeps,
): Promise<MethodCheck> {
  try {
    const { livePackageDeps, readPackage } = await import('./context')
    const services = deps ?? livePackageDeps
    const context = await readPackage(target.botId, target.teamId, services)

    if (
      context?.owner.ownerId !== target.userId ||
      context.owner.botId !== target.botId ||
      context.installed.packageId !== method.packageId
    )
      return { problem: { kind: 'package_missing' } }
    const found = readPin(context, method.skill)

    if (!found) return { problem: { kind: 'skill_missing' } }
    const { skill, pin } = found

    if (
      ((expected?.revision ?? method.revision) !== undefined &&
        (expected?.revision ?? method.revision) !== pin.revision) ||
      ((expected?.skillVersion ?? method.skillVersion) !== undefined &&
        (expected?.skillVersion ?? method.skillVersion) !== pin.skillVersion) ||
      (expected && expected.packageVersion !== pin.packageVersion)
    )
      return { problem: { kind: 'method_changed', current: pin } }
    const connections = await checkConnections(context, method, skill.needs, expected, services)

    return {
      ...(connections.problem ? { problem: connections.problem } : {}),
      pin: { ...pin, ...(connections.accounts ? { accounts: connections.accounts } : {}) },
    }
  } catch (error) {
    logError('mexerica.bot_packages.method_unread', error, { session_id: target.botId })

    return { problem: { kind: 'unavailable' } }
  }
}

async function checkConnections(
  { installed, source }: PackageContext,
  method: RequiredMethod,
  skillNeeds: string[],
  expected: MethodPin | undefined,
  deps: PackageDeps,
): Promise<{ problem?: MethodProblem; accounts?: (string | null)[] }> {
  const explicit = method.accounts ?? []
  const needs = [
    ...new Set([
      ...skillNeeds,
      ...installed.requirements.filter(({ required }) => required).map(({ provider }) => provider),
    ]),
  ]

  if (!needs.length && !explicit.length) return {}
  const accounts = await deps.methodAccounts?.(source)

  if (!accounts) return { problem: { kind: 'unavailable' }, accounts: expected?.accounts }
  const missing = missingProviders(needs, new Set(accounts.map(({ provider }) => provider)))
  const ids = explicit.map(({ provider, account }, index) => {
    const byId = expected?.accounts?.[index]
    const matching = accounts.filter((entry) => entry.provider === provider)
    const match = matching.find((entry) => entry.id === (byId ?? account))
    const labels = byId
      ? []
      : matching.filter((entry) =>
          entry.labels.some((value) => value.toLowerCase() === account.toLowerCase()),
        )
    const chosen = match?.id ?? (labels.length === 1 ? labels[0]?.id : null)

    if (!chosen) missing.push(provider)

    return chosen ?? byId ?? null
  })

  return {
    ...(ids.length ? { accounts: ids } : {}),
    ...(missing.length
      ? { problem: { kind: 'connection_missing', missing: [...new Set(missing)] } }
      : {}),
  }
}

export function methodExplanation(method: RequiredMethod, problem: MethodProblem): string {
  const name = method.skill

  switch (problem.kind) {
    case 'package_missing':
      return `The required package for "${name}" is unavailable on this Agent. Install or restore the package and ask Berga to recheck.`
    case 'skill_missing':
      return `The Agent's package does not include the required Skill "${name}". Restore it and ask Berga to recheck.`
    case 'method_changed':
      return `The method "${name}" changed. The installed Skill is version ${problem.current.skillVersion} (package ${problem.current.packageVersion}). Confirm the change with Berga to continue.`
    case 'connection_missing':
      return `The required connection for "${name}" is unavailable: ${problem.missing.join(', ')}. Allow the right account for this Agent and ask Berga to recheck.`
    case 'unavailable':
      return `Berga could not verify the required method "${name}" or its connections. Ask Berga to recheck.`
  }
}
