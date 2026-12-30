export class ClaudeActionError extends Error {
  constructor() {
    super('Claude returned an incomplete or invalid action.')
  }
}
