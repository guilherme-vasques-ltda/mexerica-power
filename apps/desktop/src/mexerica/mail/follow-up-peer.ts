import type { Message } from '../../../shared/mexerica/mail-contract'

export function followUpPeer(message: Message, address: string) {
  const sender = message.from[0]?.address.toLowerCase()
  const recipient = message.to[0]?.address.toLowerCase()

  if (
    !sender ||
    !recipient ||
    sender === recipient ||
    message.cc.length ||
    message.from.length !== 1 ||
    message.to.length !== 1 ||
    (sender !== address && recipient !== address)
  )
    return

  return { mine: sender !== address, peer: sender === address ? recipient : sender }
}
