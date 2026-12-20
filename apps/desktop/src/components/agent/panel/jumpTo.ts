import { jumpToMessage } from '../../../mexerica/chat-quote/jumpToMessage'

/** Scrolls to a chat post or conversation message and highlights it, if it is on screen. */
export function jumpTo(id: string) {
  jumpToMessage(id)
}
