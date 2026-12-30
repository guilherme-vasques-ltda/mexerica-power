export type ApprovalSourceRequest = {
  teamId: string
  sessionId: string
  waitId: string
  toolCallId: string
}

export type ApprovalSourceMessage = {
  channelId: string
  messageId: string
  text: string
}
