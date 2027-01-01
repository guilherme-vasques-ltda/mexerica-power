/**
 * Said in place of the project decisions whose last editor is neither a reader of the conversation
 * nor someone who may edit the project now: how many there are, never what they say.
 */
export const withheldDecisions = (count: number) =>
  count > 0
    ? `Project decisions you cannot use here: ${String(count)}. Whoever last edited each one cannot edit the project now. You cannot see what they say: do not guess it or look for it elsewhere. When asked what the project decided, say in one short sentence that there is a decision you cannot use, why, and that the project’s creator or a team administrator can check it in the project Wiki and save an edit.`
    : undefined
