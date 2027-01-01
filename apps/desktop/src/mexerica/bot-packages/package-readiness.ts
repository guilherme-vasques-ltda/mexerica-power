import { parseBotPackage, parseInstalledBots } from './contract.ts'

import type { PackageRequirementsSource } from '../project-workspaces/contract.ts'

/** Read current connection grants directly; the package contains no account data. */
export async function verifyPackageRequirements(teamId: string, source: PackageRequirementsSource) {
  const team = encodeURIComponent(teamId)
  const answer = await window.api.mexericaBotPackagesRequest(
    'GET',
    `/agent/mexerica-bot-packages/teams/${team}/installed`,
  )

  if (!answer.ok) throw new Error('Could not verify Bot package connections')
  const bot = parseInstalledBots(answer.body).find((item) => item.botId === source.botId)

  if (bot?.packageId !== source.packageId) throw new Error('Bot package changed')
  const packageAnswer = await window.api.mexericaBotPackagesRequest(
    'GET',
    `/agent/mexerica-bot-packages/bots/${encodeURIComponent(source.botId)}`,
  )

  if (!packageAnswer.ok) throw new Error('Could not verify Bot package connections')
  const body = packageAnswer.body

  if (
    !body ||
    typeof body !== 'object' ||
    !Array.isArray((body as Record<string, unknown>).requirements) ||
    !(body as { requirements: unknown[] }).requirements.every((item) => {
      if (!item || typeof item !== 'object') return false
      const row = item as Record<string, unknown>

      return (
        typeof row.provider === 'string' &&
        typeof row.reason === 'string' &&
        typeof row.required === 'boolean' &&
        ['ready', 'missing', 'unknown'].includes(String(row.state))
      )
    })
  )
    throw new Error('Could not verify Bot package connections')
  const pack = parseBotPackage(packageAnswer.body)

  if (pack.packageId !== source.packageId || pack.revision !== source.revision)
    throw new Error('Bot package changed')
  if (pack.requirements.some((item) => item.required && item.state !== 'ready'))
    throw new Error('Required Bot package connections are not ready')
  const currentTeam = await window.api.mexericaBotPackagesRequest(
    'GET',
    `/agent/mexerica-bot-packages/teams/${team}/installed`,
  )

  if (!currentTeam.ok) throw new Error('Could not verify Bot package connections')
  const currentBot = parseInstalledBots(currentTeam.body).find(
    (item) => item.botId === source.botId,
  )

  if (currentBot?.packageId !== source.packageId) throw new Error('Bot package changed')

  return pack.requirements
}
