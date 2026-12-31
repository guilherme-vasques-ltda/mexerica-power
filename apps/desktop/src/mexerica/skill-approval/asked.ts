// "Review in Skills" from a conversation: the Skills page opens on the approval queue, at the
// skill asked for, once.
let asked: string | undefined

export function askSkillApproval(name: string) {
  asked = name
}

export function askedSkillApproval(): string | undefined {
  const name = asked

  // React may run the first render twice; both must read the same answer.
  if (name !== undefined)
    queueMicrotask(() => {
      if (asked === name) asked = undefined
    })

  return name
}
