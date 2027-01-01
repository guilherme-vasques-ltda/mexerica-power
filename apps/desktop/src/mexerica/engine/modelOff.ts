import { createElement } from 'react'

import { ModelOffNotice } from './ModelOffNotice'

import type { RuntimeControl } from '../../components/agent/panel/RuntimeSelector'
import type { RuntimeExecution } from '../../lib/runtimeExecution'

/** Whether the server no longer runs the chat's model, as its owner's list or its state says. */
export const modelOff = (
  control: Pick<RuntimeControl, 'options' | 'value'> | undefined,
  state?: RuntimeExecution,
) =>
  state?.modelOff === true ||
  Boolean(control?.options?.some(({ id, local }) => id === control.value?.id && local?.modelOff))

/** Says so above the composer: what is sent waits until its owner chooses another. */
export const modelOffNotice = (onChoose?: () => void) => ({
  notice: createElement(ModelOffNotice, { onChoose }),
  reason: null,
})
