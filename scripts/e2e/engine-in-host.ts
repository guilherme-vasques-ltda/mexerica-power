// Mexerica: the Desktop's real built-in AI, its catalog and its copy to Pi, inside the host of a
// second computer. Keys stay in a file in place of the system's store, and a loopback port does
// what the window asks for.
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { selectionCatalog } from '../../apps/desktop/electron/main/mexerica/engine/catalog.ts'
import { EngineHost } from '../../apps/desktop/electron/main/mexerica/engine/host.ts'
import { engineTransport } from '../../apps/desktop/electron/main/mexerica/engine/transport.ts'
import { piConnections } from '../../apps/desktop/electron/main/mexerica/pi-connections.ts'
import { pairedWith, piHome } from '../../apps/desktop/electron/main/mexerica/pi-pair.ts'

import type { TunnelPurpose } from '../../apps/desktop/electron/main/local-runtime/tunnel-protocol.ts'

type Request = {
  instanceId?: string
  key?: string
  baseUrl?: string
  models?: string[]
  visible?: string[]
}

export function startVps(
  _device: unknown,
  root: string,
  _bundle: string,
  _cli: string | undefined,
  notify: () => void,
) {
  const { E2E_ENGINE_OWNER: owner = '', E2E_ENGINE_FILE: file = '' } = process.env
  const { deviceId } = JSON.parse(readFileSync(join(root, 'device-identity.json'), 'utf8')) as {
    deviceId: string
  }
  const who = { owner, device: deviceId, server: process.env.NUPHOS_API_URL ?? '' }
  const store = join(root, 'e2e-keys.json')
  const all = (): Record<string, string> => {
    try {
      return JSON.parse(readFileSync(store, 'utf8')) as Record<string, string>
    } catch {
      return {}
    }
  }
  const save = (value: Record<string, string>) => writeFileSync(store, JSON.stringify(value))
  const keys = {
    get: async (name: string) => all()[name] ?? null,
    set: async (name: string, value: string) => save({ ...all(), [name]: value }),
    delete: async (name: string) => {
      const { [name]: _gone, ...rest } = all()

      save(rest)
    },
  }
  const identity = () => who
  const host = new EngineHost({ root, file, keys, identity, modelList: () => true })
  const catalog = selectionCatalog({
    host,
    root,
    file,
    keys,
    identity,
    modelList: () => true,
    piConnection: pairedWith(root),
    notify,
  })
  const transport = engineTransport(host)
  const signal = new AbortController().signal
  const pi = piConnections(piHome(root, owner), async () => {
    await catalog.refresh()
  })
  const run: Record<string, (request: Request) => Promise<unknown>> = {
    '/connect': ({ key = '', baseUrl = '', models = [], instanceId }) =>
      catalog.connect(
        {
          card: 'other',
          label: 'Acme',
          instanceId,
          value: { name: 'Acme', type: 'openai-chat', baseUrl, models, apiKey: key },
        },
        models[0],
      ),
    '/show': ({ instanceId = '', visible = [] }) =>
      catalog.models({
        id: instanceId,
        signal,
        managedModels: async () => [],
        action: { visible, showNew: false },
      }),
    '/copy': async ({ instanceId = '', models = [] }) =>
      pi.copy(await catalog.copyable(instanceId), models, signal),
    '/pi': async () => pi.list(),
    '/pi-remove': ({ instanceId = '' }) => pi.remove(instanceId),
  }

  createServer((request, response) => {
    let body = ''

    request.on('data', (part) => {
      body += String(part)
    })
    request.on('end', () => {
      void Promise.resolve()
        .then(() => run[request.url ?? ''](JSON.parse(body || '{}') as Request))
        .then(
          (value) => response.end(JSON.stringify({ value: value ?? null })),
          (error: unknown) => response.writeHead(500).end(String(error)),
        )
    })
  }).listen(Number(process.env.E2E_ENGINE_PORT), '127.0.0.1')
  void catalog.refresh()

  return {
    refresh: () => catalog.refresh(),
    status: () => catalog.status(),
    open: (purpose: TunnelPurpose, id?: string) => (id ? transport.open(purpose, id) : null),
    close() {
      transport.close()
      host.close()
    },
  }
}
