import { messageGoneInChatText } from '../notification-target/texts'
import { setNotificationLocate } from '../notification-target/locateStore'

// Negative, so it never stands for one of the notification clicks, which count up from one.
let click = 0

/** Has whichever pane shows the conversation scroll to the message once it is loaded. */
export function locateMessage(at: { sessionId: string; messageId: string }) {
  click -= 1
  setNotificationLocate({
    click,
    sessionId: at.sessionId,
    target: { messageId: at.messageId },
    missingNotice: messageGoneInChatText(),
    stillGo: () => true,
  })
}
