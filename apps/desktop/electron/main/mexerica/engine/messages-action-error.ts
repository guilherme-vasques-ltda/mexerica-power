const ACTION_ERROR = 'The AI returned an incomplete or invalid action.'
const CHECK_BEFORE_RETRY =
  'An earlier action may already have run. Check the conversation before sending again.'

export class MessagesActionError extends Error {
  readonly kind: 'invalid_messages_action' | 'invalid_messages_action_after_tool'

  constructor(afterTool: boolean) {
    super(afterTool ? `${ACTION_ERROR} ${CHECK_BEFORE_RETRY}` : ACTION_ERROR)
    this.kind = afterTool ? 'invalid_messages_action_after_tool' : 'invalid_messages_action'
  }
}
