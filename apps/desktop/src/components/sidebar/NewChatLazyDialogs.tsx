// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import type { NewGroupChatDialog } from './NewGroupChatDialog'
import type { ConnectAiStep } from '../../mexerica/first-use/ConnectAiStep'
import type { BotImportDialog } from '../channels/BotImportDialog'
import type { BotTemplateDialog } from '../channels/BotTemplateDialog'
import type { BotTemplatePicker } from '../channels/BotTemplatePicker'
import type { ComponentProps } from 'react'

const ConnectAiStepInner = lazy(() =>
  import('../../mexerica/first-use/ConnectAiStep').then((m) => ({ default: m.ConnectAiStep })),
)
const BotImportDialogInner = lazy(() =>
  import('../channels/BotImportDialog').then((m) => ({ default: m.BotImportDialog })),
)
const BotTemplateDialogInner = lazy(() =>
  import('../channels/BotTemplateDialog').then((m) => ({ default: m.BotTemplateDialog })),
)
const BotTemplatePickerInner = lazy(() =>
  import('../channels/BotTemplatePicker').then((m) => ({ default: m.BotTemplatePicker })),
)
const NewGroupChatDialogInner = lazy(() =>
  import('./NewGroupChatDialog').then((m) => ({ default: m.NewGroupChatDialog })),
)

export function LazyConnectAiStep(props: ComponentProps<typeof ConnectAiStep>) {
  return (
    <Suspense fallback={null}>
      <ConnectAiStepInner {...props} />
    </Suspense>
  )
}

export function LazyBotImportDialog(props: ComponentProps<typeof BotImportDialog>) {
  return (
    <Suspense fallback={null}>
      <BotImportDialogInner {...props} />
    </Suspense>
  )
}

export function LazyBotTemplateDialog(props: ComponentProps<typeof BotTemplateDialog>) {
  return (
    <Suspense fallback={null}>
      <BotTemplateDialogInner {...props} />
    </Suspense>
  )
}

export function LazyBotTemplatePicker(props: ComponentProps<typeof BotTemplatePicker>) {
  return (
    <Suspense fallback={null}>
      <BotTemplatePickerInner {...props} />
    </Suspense>
  )
}

export function LazyNewGroupChatDialog(props: ComponentProps<typeof NewGroupChatDialog>) {
  return (
    <Suspense fallback={null}>
      <NewGroupChatDialogInner {...props} />
    </Suspense>
  )
}
