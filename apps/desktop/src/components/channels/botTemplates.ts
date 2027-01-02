// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { queryOptions, useQuery } from '@tanstack/react-query'

import { api } from '../../api'
import { parseAtlasError } from '../../api/errors'
import { BOT_AVATARS } from '../../lib/botAvatars'
import { queryKeys } from '../../lib/query/keys'
import { isMexeriquinha } from '../../mexerica/mexeriquinhas'
import { localizeTemplateCard } from '../../mexerica/bot-packages/templateLocales'
import { catalogMessages } from '../../mexerica/bot-packages/texts'

import { templateRole } from './templateRoles'

import type { BotTemplate } from '../../api/bot-import-types'

/**
 * What a template card shows before a Bot is added, read from the catalog bundled with the app.
 * `role` is the Mexeriquinha it wears and the avatar a Bot made from it starts with.
 */
export type BotTemplateCard = BotTemplate & { role: string }

const builtInAvatar = (avatar: string) =>
  (BOT_AVATARS as readonly string[]).includes(avatar) || isMexeriquinha(avatar)

// `ipcRenderer.invoke` rejections arrive as
// `Error invoking remote method 'agent:foo': Error: <message>`.
const IPC_WRAPPER = /^Error invoking remote method '[^']*':\s*(?:[A-Za-z]*Error:\s*)?/

/** The message a failed IPC call carried, without Electron's wrapper or the backend's
 *  structured error encoding (a failed apply or status call arrives encoded). */
export const ipcErrorMessage = (cause: unknown, fallback: string) => {
  const message =
    cause instanceof Error ? parseAtlasError(cause).message.replace(IPC_WRAPPER, '').trim() : ''

  return message || fallback
}

/**
 * The catalog, featured templates first. A template naming an avatar this app lacks is left out.
 * It is bundled with the app, so it is read even while the network is down.
 */
export const botTemplatesQuery = () =>
  queryOptions({
    queryKey: queryKeys.botTemplates(),
    queryFn: async () => {
      const templates = await api.agentListBotTemplates()
      const messages = templates.length > 0 ? await catalogMessages() : {}

      return templates
        .filter((template) => builtInAvatar(template.avatar))
        .map((template): BotTemplateCard => {
          const localized = localizeTemplateCard(template, messages)

          return { ...localized, role: templateRole(localized) }
        })
        .sort((a, b) => Number(b.featured) - Number(a.featured))
    },
    staleTime: 60_000,
    retry: 1,
    networkMode: 'always',
  })

export function useBotTemplates() {
  return useQuery(botTemplatesQuery())
}
