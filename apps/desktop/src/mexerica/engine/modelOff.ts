import { createElement } from 'react'

import { ModelOffNotice } from './ModelOffNotice'

/** The server no longer runs the chat's model: what is sent waits until its owner chooses another. */
export const modelOffNotice = (onChoose?: () => void) => ({
  notice: createElement(ModelOffNotice, { onChoose }),
  reason: null,
})
