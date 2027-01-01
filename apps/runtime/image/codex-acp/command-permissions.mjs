// A goal or a review starts its turn without bringing permissions, unlike a message: Codex runs it
// with those of the last turn, or with the read-only ones a session opens with. So the ones chosen
// for the conversation are set first. "See the plan first" keeps the profile it opened with.

export function patchCodexCommandPermissions(source) {
  const replaceOnce = (text, from, to) => {
    if (text.split(from).length !== 2) throw new Error(`Expected one Codex command: ${from.trim()}`)
    return text.replace(from, () => to)
  }
  const apply =
    'await this.runWithProcessCheck(() => this.codexAcpClient.mexericaApplyPermissions(sessionState));\n'
  const review = '    return await this.runWithProcessCheck(() => this.codexAcpClient.runReview(\n'
  const resume =
    '        return this.createGoalCommandResult(await this.runWithProcessCheck(() => this.codexAcpClient.resumeGoal(\n'
  const goal =
    '    return this.createGoalCommandResult(await this.runWithProcessCheck(() => this.codexAcpClient.setGoal(\n'
  const method = '  async setCollaborationMode(sessionId, mode, currentModelId) {\n'
  let patched = replaceOnce(source, review, `    ${apply}${review}`)
  patched = replaceOnce(patched, resume, `        ${apply}${resume}`)
  patched = replaceOnce(patched, goal, `    ${apply}${goal}`)
  return replaceOnce(
    patched,
    method,
    `  async mexericaApplyPermissions({ sessionId, agentMode, additionalDirectories, mexericaPlanFirst }) {
    if (mexericaPlanFirst) return;
    await this.codexClient.threadSettingsUpdate({
      threadId: sessionId,
      approvalPolicy: agentMode.approvalPolicy,
      sandboxPolicy: addAdditionalDirectoriesToSandboxPolicy(agentMode.sandboxPolicy, additionalDirectories)
    });
  }
${method}`,
  )
}
