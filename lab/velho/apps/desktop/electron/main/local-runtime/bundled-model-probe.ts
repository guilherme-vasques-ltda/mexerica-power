// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { probeExtras } from '../mexerica/ai-gateway-config.ts'

import { agentEnv } from './config.ts'
import { customProviderLaunch } from './custom-provider.ts'
import { probeLocalModels } from './model-probe.ts'

import type { LocalRuntimeBundle } from './config.ts'
import type { ProbeModelsRun } from './controller-types.ts'
import type { KeyStore } from './custom-provider.ts'
import type { ProbeExtra } from '../mexerica/ai-gateway-config.ts'

/** `probeModels` for a host that stages `bundle`: the adapter runs as it would under openab. */
/** `keys` holds the custom providers' keys, whose models the probe then offers. */
/** `extra` adds another provider of ours, such as IA do Mexerica: its variables and model ids. */
export function bundledModelProbe(
  bundle: () => LocalRuntimeBundle | null,
  keys?: KeyStore,
  extra?: (provider: string, agentHome: string) => Promise<ProbeExtra>,
) {
  return async ({ provider, workspace, env, cliPath, agentHome }: ProbeModelsRun) => {
    const staged = bundle()
    const adapter = staged?.adapters[provider]

    if (!staged || !adapter) throw new Error('The local runtime is not bundled')
    const ours = await extra?.(provider, agentHome).catch(() => null)
    const custom = keys && (await customProviderLaunch(keys, provider, agentHome, { cliPath, env }))

    const extras = probeExtras(custom, ours ?? undefined)

    return probeLocalModels({
      nodeExecPath: process.execPath,
      adapter: adapter.entry,
      cwd: workspace,
      env: agentEnv({
        provider,
        bundle: staged,
        adapter,
        nodeExecPath: process.execPath,
        cliPath,
        agentHome,
        workspace,
        openabHome: workspace,
        port: 0,
        authKey: '',
        env,
      }),
      ...extras,
    })
      .catch((error: unknown) => {
        // The adapter could not open a session (an older CLI than the shim expects, a slow
        // first start): the custom provider's saved models are known without it, so offer
        // those and leave their controls to a later read that does open one.
        const saved = extras.models ?? []
        const first = saved[0]

        if (!first) throw error

        return {
          models: saved.map((id) => ({ id, name: id })),
          defaultModel: first,
          controls: { [first]: { effort: [], fast: [] } },
        }
      })
      .finally(() => custom?.close?.())
  }
}
