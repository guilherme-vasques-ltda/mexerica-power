// A chat-surface turn is told so explicitly rather than left to infer it from
// the rendered user message: an inference buried in the user's text loses to
// the explicit instructions around it, which is why the acknowledgement line
// never appeared when the prompt asked the model to notice "wrote in #channel".
import { describe, expect, test } from 'bun:test'

import { chatSurfaceMessage } from './agent'

describe('chatSurfaceMessage', () => {
  test('names the surface the reader is actually in', () => {
    expect(chatSurfaceMessage('a Slack thread')).toContain('a Slack thread')
  })
})
