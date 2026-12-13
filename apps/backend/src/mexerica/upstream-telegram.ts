/**
 * The origin's Telegram bots (routes/telegram.ts and routes/telegram-installations.ts) stay off:
 * neither the webhook nor the team routes are mounted, so no bot can be connected and no chat
 * mapped. What reads the mappings finds none and does nothing.
 */
export const UPSTREAM_TELEGRAM_ENABLED = false as boolean
