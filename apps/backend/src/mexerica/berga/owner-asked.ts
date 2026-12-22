/** Whether the owner asked for what a leader's tool is about to do: a request of their own, signed in, in this turn. */
export const ownerAsked = (ctx: { ownerRequestId?: string }) => Boolean(ctx.ownerRequestId)
