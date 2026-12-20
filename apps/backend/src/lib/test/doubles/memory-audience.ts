import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/preview-tools/memory-audience'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/preview-tools/memory-audience', actual)

await mock.module('@/lib/claude-code-preview/preview-tools/memory-audience', () => double)

export const useMemoryAudience = makeInstaller<typeof actual>(
  '@/lib/claude-code-preview/preview-tools/memory-audience',
)
