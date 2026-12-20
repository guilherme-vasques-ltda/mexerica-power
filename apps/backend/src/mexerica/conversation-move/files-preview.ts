// MEP-1353: what the move preview says about carrying a conversation's own files.
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import {
  developmentRuntimeEndpoint,
  requireRuntimeInstance,
} from '@/lib/claude-code-preview/runtime-catalog'
import { conversationFileManifest } from '@/lib/claude-code-preview/runtime-file'
import { assertRuntimeFileImportSupported } from '@/lib/claude-code-preview/runtime-file-import-capability'
import { AppError } from '@/lib/errors'

import type { ConversationFileManifest } from './files-manifest'

export type ConversationFilesPreview =
  | {
      count: number
      bytes: number
      overLimit?: NonNullable<ConversationFileManifest['overLimit']>
    }
  | { unavailable: 'unsupported' | 'offline' }

/** Whether a runtime on the source side can build the conversation's file manifest. */
export async function sourceSupportsConversationFiles(
  teamId: string,
  userId: string,
  runtimeId: string,
): Promise<boolean> {
  try {
    const instance = await requireRuntimeInstance(teamId, runtimeId, userId)

    if (instance.kind === 'local') {
      const ref = parseLocalRuntimeId(runtimeId)

      if (!ref) return false
      const presence = await runtimePresenceStore().get(ref.userId, ref.deviceId)

      return Boolean(presence?.status?.conversationFiles)
    }
    const endpoint = developmentRuntimeEndpoint(instance.provider, 'control')

    if (!endpoint) return false
    await controlRegistry.acquire(teamId, endpoint)

    return controlRegistry.runtimeJobs(teamId, endpoint).includes('panel')
  } catch {
    return false
  }
}

export async function previewConversationFiles(
  teamId: string,
  userId: string,
  sourceRuntimeId: string,
  sessionId: string,
): Promise<ConversationFilesPreview> {
  try {
    const manifest = await conversationFileManifest(teamId, userId, sourceRuntimeId, sessionId)

    return {
      count: manifest.count,
      bytes: manifest.bytes,
      ...(manifest.overLimit ? { overLimit: manifest.overLimit } : {}),
    }
  } catch (error) {
    if (
      error instanceof AppError &&
      (error.code === 'conversation_files_unsupported' || error.code === 'file_import_unsupported')
    )
      return { unavailable: 'unsupported' }

    return { unavailable: 'offline' }
  }
}

export async function previewFilesDestination(
  teamId: string,
  userId: string,
  runtimeId: string,
): Promise<'ok' | 'unsupported'> {
  try {
    await assertRuntimeFileImportSupported(teamId, userId, runtimeId)

    return 'ok'
  } catch {
    return 'unsupported'
  }
}
