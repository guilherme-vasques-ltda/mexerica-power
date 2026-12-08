type WithInstructions = { userId: string; kind?: unknown; instructions?: unknown }

/**
 * A Bot's standing instructions are its owner's: whoever else reads its chat, a person or
 * their agent, gets the conversation without them. A group chat's shared setup is every
 * member's, so it stays.
 */
export function instructionsShownTo<T extends WithInstructions>(
  conversation: T,
  viewerId: string,
): T['instructions'] | undefined {
  return conversation.userId === viewerId || conversation.kind === 'channel'
    ? conversation.instructions
    : undefined
}
