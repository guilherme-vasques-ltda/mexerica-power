/**
 * The origin's own WhatsApp agent (routes/whatsapp.ts and lib/whatsapp/poller.ts) stays off:
 * its routes are not mounted and its poller does not start. Mexerica's WhatsApp lives in
 * mexerica/whatsapp and apps/whatsapp-bridge and is unaffected.
 */
export const UPSTREAM_WHATSAPP_ENABLED = false as boolean
