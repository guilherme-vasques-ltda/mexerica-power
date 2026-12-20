// Deleting a Box removes the machine and its disk for good, so it asks the person first even
// with Full Access. Agents that ask for every call are asked by the permission bridge.
import { boxToolModule } from '@/lib/claude-code-preview/preview-tools/boxes'
import { toolError } from '@/lib/mcp/protocol'
import { commandApproval } from '@/mexerica/computer-access/command-approval'
import { savedLanguage } from '@/mexerica/push-copy'

import { classifyToolCall } from './classify'

import type {
  PreviewToolContext,
  PreviewToolModule,
} from '@/lib/claude-code-preview/preview-tool-context'
import type { CommandApproval } from '@/mexerica/computer-access/command-approval'
import type { SupportedLanguage } from '@/mexerica/error-copy'

/** What the card asks, in the language the account picked. */
const DELETE_BOX: Record<SupportedLanguage, string> = {
  en: 'Delete the Box {box} and its disk',
  'pt-BR': 'Apagar a Box {box} e o disco dela',
  'pt-PT': 'Apagar a Box {box} e o respetivo disco',
  es: 'Eliminar la Box {box} y su disco',
  'es-AR': 'Eliminar la Box {box} y su disco',
  fr: 'Supprimer la Box {box} et son disque',
  it: 'Eliminare la Box {box} e il suo disco',
  de: 'Die Box {box} und ihre Festplatte löschen',
  pl: 'Usuń Box {box} i jej dysk',
  ru: 'Удалить Box {box} и её диск',
  uk: 'Видалити Box {box} і її диск',
  hi: 'Box {box} और उसकी डिस्क हटाएँ',
  bn: 'Box {box} ও এর ডিস্ক মুছে ফেলুন',
  ur: 'Box {box} اور اس کی ڈسک حذف کریں',
  gn: 'Embogue Caja {box} ha idisco',
  id: 'Hapus Box {box} beserta disknya',
  ja: 'Box {box} とそのディスクを削除',
  ko: 'Box {box} 및 해당 디스크 삭제',
  th: 'ลบ Box {box} และดิสก์ของ Box นี้',
  'zh-Hans': '删除 Box {box} 及其磁盘',
  'zh-Hant': '刪除 Box {box} 及其磁碟',
}

function approvalFor(ctx: PreviewToolContext): CommandApproval | undefined {
  return commandApproval(
    {
      userId: ctx.userId,
      conversationOwnerUserId: ctx.conversationOwnerUserId,
      teamId: ctx.teamId,
      sessionId: ctx.sessionId,
      origin: ctx.turnOrigin ?? 'user',
      ...(ctx.turnKey ? { turnKey: ctx.turnKey } : {}),
    },
    ctx.agentRuntime,
  )
}

export function gateBoxDelete(
  module: PreviewToolModule,
  ctx: PreviewToolContext,
  approve: CommandApproval | undefined = approvalFor(ctx),
  languageOf: (userId: string) => Promise<SupportedLanguage | null> = savedLanguage,
): PreviewToolModule {
  if (!approve) return module

  return {
    ...module,
    handlers: (handlerCtx) => {
      const handlers = module.handlers(handlerCtx)
      const update = handlers.update_box

      if (!update) return handlers

      return {
        ...handlers,
        update_box: async (args) => {
          if (classifyToolCall('update_box', args).catastrophic) {
            const deviceId = typeof args.deviceId === 'string' ? args.deviceId : ''
            const language = await languageOf(ctx.userId).catch(() => null)
            const refusal = await approve(
              { deviceId, label: 'Box' },
              DELETE_BOX[language ?? 'en'].replace('{box}', deviceId),
              undefined,
              false,
              true,
            )

            if (refusal) return toolError(refusal)
          }

          return update(args)
        },
      }
    },
  }
}

/** The Box tools, with deleting a Box asked for first. */
export function gatedBoxToolModule(ctx: PreviewToolContext): PreviewToolModule {
  return gateBoxDelete(boxToolModule(ctx), ctx)
}
