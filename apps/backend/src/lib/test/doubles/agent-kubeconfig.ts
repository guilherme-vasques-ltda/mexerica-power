import { mock } from 'bun:test'

import * as actual from '@/lib/byos/agent-kubeconfig'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/byos/agent-kubeconfig', actual)

await mock.module('@/lib/byos/agent-kubeconfig', () => double)

export const useAgentKubeconfig = makeInstaller<typeof actual>('@/lib/byos/agent-kubeconfig')
