// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Suspense, lazy } from 'react'

import type { NewGroupChatDialog } from './NewGroupChatDialog'
import type { LocalAgentSetupCards } from '../../views/onboarding/setup/LocalAgentsStep'
import type { BotImportDialog } from '../channels/BotImportDialog'
import type { BotTemplateDialog } from '../channels/BotTemplateDialog'
import type { BotTemplatePicker } from '../channels/BotTemplatePicker'
import type { ComponentProps } from 'react'

const LocalAgentSetupCardsInner = lazy(() =>
  import('../../views/onboarding/setup/LocalAgentsStep').then((m) => ({
    default: m.LocalAgentSetupCards,
  })),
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

export function LazyLocalAgentSetupCards(props: ComponentProps<typeof LocalAgentSetupCards>) {
  return (
    <Suspense fallback={null}>
      <LocalAgentSetupCardsInner {...props} />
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
