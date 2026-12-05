export class BotStorageError extends Error {
  constructor(
    readonly status: 400 | 404 | 409 | 413 | 503 | 507,
    readonly code: string,
    message: string,
  ) {
    super(message)
  }
}
