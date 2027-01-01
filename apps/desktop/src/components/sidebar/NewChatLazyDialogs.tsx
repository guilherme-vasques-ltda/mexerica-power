// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { lazyView } from '../lazyView'

export const LazyConnectAiStep = lazyView(() =>
  import('../../mexerica/first-use/ConnectAiStep').then((m) => m.ConnectAiStep),
)

export const LazyBotImportDialog = lazyView(() =>
  import('../channels/BotImportDialog').then((m) => m.BotImportDialog),
)

export const LazyBotTemplateDialog = lazyView(() =>
  import('../channels/BotTemplateDialog').then((m) => m.BotTemplateDialog),
)

export const LazyBotTemplatePicker = lazyView(() =>
  import('../channels/BotTemplatePicker').then((m) => m.BotTemplatePicker),
)

export const LazyNewGroupChatDialog = lazyView(() =>
  import('./NewGroupChatDialog').then((m) => m.NewGroupChatDialog),
)

export const LazyFindChannel = lazyView(() =>
  import('../../mexerica/channels/FindChannel').then((m) => m.FindChannel),
)
