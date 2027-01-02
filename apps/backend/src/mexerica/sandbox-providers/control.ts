import { AppError } from '@/lib/errors'

import { beamCredentials, railwayCredentials, vercelCredentials } from './providers'

import type { CloudMachineState } from '../box-drivers/types'
import type { Provider } from '@opencoredev/sandbox-sdk/provider'

async function boxdMachines(apiKey: string) {
  const { Boxd } = await import('@boxd-sh/sdk')

  return new Boxd({
    apiKey,
    baseURL: 'https://boxd.sh:9443',
    maxRetries: 0,
    timeout: 30000,
  }).machines.list()
}

async function upstashMachines(apiKey: string) {
  const { Box } = await import('@upstash/box')

  return Box.list({ apiKey, baseUrl: 'https://us-east-1.box.upstash.com', enableTelemetry: false })
}

// A connect on these adapters may exec in a paused guest to read SDK metadata.
// Query the control plane instead so background checks cannot wake a paid machine.
export async function controlState(
  name: string,
  key: string,
  id: string,
): Promise<CloudMachineState | undefined> {
  if (name === 'boxd') {
    const machine = (await boxdMachines(key)).find((box) => box.id === id)

    if (!machine || machine.status === 'destroyed') return 'gone'

    return machine.status === 'running' ? 'running' : 'paused'
  }
  if (name === 'upstash') {
    const machine = (await upstashMachines(key)).find((box) => box.id === id)

    if (!machine) return 'gone'

    return machine.status === 'running' || machine.status === 'idle' ? 'running' : 'paused'
  }
}

// The SDK list on some adapters also reads the SDK marker from inside each VM.
// Verification needs only permission to enumerate the account, never guest access.
export async function verifyAccount(provider: Provider, text: string) {
  const apiKey = text.trim()

  try {
    switch (provider.name) {
      case 'boxd':
        await boxdMachines(apiKey)

        return
      case 'upstash':
        await upstashMachines(apiKey)

        return
      case 'archil': {
        const { Archil } = await import('disk')

        await new Archil({ apiKey, region: 'aws-us-east-1' }).sandboxes.list()

        return
      }
      case 'railway': {
        const { Sandbox } = await import('railway')

        await Sandbox.list(railwayCredentials(text))

        return
      }
      case 'vercel': {
        const { Sandbox } = await import('@vercel/sandbox')

        await Sandbox.list(vercelCredentials(text))

        return
      }
      case 'beam': {
        const { token } = beamCredentials(text)
        const response = await fetch('https://app.beam.cloud/api/v1/gateway/containers', {
          headers: { Authorization: `Bearer ${token}` },
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
        })

        await response.body?.cancel()
        if (!response.ok)
          throw Object.assign(new Error('Account lookup failed.'), { status: response.status })

        return
      }
      default:
        await provider.list({})
    }
  } catch (error) {
    if (error && typeof error === 'object') {
      const status =
        'status' in error ? error.status : 'statusCode' in error ? error.statusCode : undefined

      if (status === 401 || status === 403)
        throw new AppError(400, 'box_account_key_rejected', 'Check the provider credentials.')
    }
    throw error
  }
}
