// Checked by the typecheck: the server and the app agree on every shape, in both directions.
import { expect, test } from 'bun:test'

import type * as server from './contract'
import type * as app from '../../../../desktop/shared/mexerica/quick-question'

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

const same: [
  Same<server.QuickQuestionOffer, app.QuickQuestionOffer>,
  Same<server.QuickQuestionRequest, app.QuickQuestionRequest>,
  Same<server.QuickQuestionAnswer, app.QuickQuestionAnswer>,
  Same<server.QuickQuestionContinueRequest, app.QuickQuestionContinueRequest>,
  Same<server.QuickQuestionContinuation, app.QuickQuestionContinuation>,
] = [true, true, true, true, true]

test('the server answers in the shapes the app reads', () => {
  expect(same).toHaveLength(5)
})
