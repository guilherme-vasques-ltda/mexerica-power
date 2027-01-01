// Mexerica: a Vault item its owner shares with a server of their own, opened there by an Agent on Pi.
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { seal, wrap } from '../../apps/desktop/electron/vault/crypto.ts'

import { must } from './binding-access-scenarios.ts'
import { dispatched } from './mexerica-ai-steps.ts'
import { artifacts } from './processes.ts'
import { pass } from './run-pi-common.ts'

import type { startProvider } from './run-pi-provider.ts'
import type { Agent, Json } from './run-pi-common.ts'
import type { Stack } from './stack.ts'

export const VAULT_VALUE = 'fictional-vault-value'
const ITEM = 'deploy-token'

/** The owner's own device in their Vault, with the CLI. A server offers its key as it joins, so this goes first. */
export function ownerVault(stack: Stack, cli: string, env: Record<string, string>) {
  const home = join(artifacts, 'owner')
  const config = join(home, 'cli.yaml')
  const vault = (args: string[]) =>
    execFileSync(cli, ['vault', ...args], {
      env: { ...env, HOME: home, NUPHOS_CLI_CONFIG: config },
      encoding: 'utf8',
    })

  mkdirSync(home, { recursive: true })
  writeFileSync(config, `token: ${stack.token}\napi: ${stack.apiUrl}\n`, { mode: 0o600 })
  vault(['enroll', '--name', 'Owner'])

  return vault
}

/** The owner approves the server, and saves an item for both as the app does. */
async function share(vault: ReturnType<typeof ownerVault>, as: Agent['as']) {
  const devices = ((await as('GET', '/vault/devices')).body as Json).devices as Json[]
  const server = devices.find(({ state }) => state === 'pending')

  must(server, `the server to wait for approval in the Vault, got ${JSON.stringify(devices)}`)
  vault(['approve', String(server.id), '--yes'])
  const key = randomBytes(32)
  const saved = await as('PUT', `/vault/items/${ITEM}`, {
    ciphertext: seal(key, ITEM, Buffer.from(VAULT_VALUE)),
    keys: devices.map(({ id, publicKey }) => ({
      deviceId: id,
      wrapped: wrap(key, ITEM, Buffer.from(publicKey, 'base64')),
    })),
    updatedAt: null,
  })

  must(saved.status < 300, `the item to be saved, got ${saved.text}`)
}

/** `agent` asks before it acts and talks to `provider`. */
export async function openVaultItem(
  vault: ReturnType<typeof ownerVault>,
  agent: Agent,
  provider: Awaited<ReturnType<typeof startProvider>>,
  deviceId: string,
) {
  const { as } = agent

  await share(vault, as)
  const owner = String(((await as('GET', '/auth/me')).body as Json).id)
  /** Asks for the item; returns what the model is told. */
  const ask = async (say: string, decision: 'allow' | 'reject') => {
    const from = provider.asked.length
    const call = dispatched('vault_get', { label: 'Open', owner, item: ITEM, device: deviceId })
    const { cards } = await agent.turn(say, [call], { decision })

    must(
      cards.length === 1 && cards[0]!.toolName === 'vault_get',
      `one Vault card, got ${JSON.stringify(cards)}`,
    )

    return JSON.stringify((provider.asked.slice(from).at(-1)!.body.messages as Json[]).at(-1))
  }
  const pathIn = (told: string) => told.split(/["\\\s]/u).find((part) => part.endsWith('.' + ITEM))
  const refused = await ask('Open the token', 'reject')

  must(!pathIn(refused), `nothing opened after a no, got ${refused}`)
  const told = await ask('Open the token now', 'allow')
  const file = pathIn(told)

  must(file && existsSync(file), `the path of the opened item, got ${told}`)
  must(readFileSync(file, 'utf8').trim() === VAULT_VALUE, 'the value in the file')
  must((statSync(file).mode & 0o077) === 0, 'a file only its account reads')
  must(!JSON.stringify(provider.asked).includes(VAULT_VALUE), 'the value never to reach the model')
  pass('a Vault item opens on the server after a yes, and its value stays there')
}
