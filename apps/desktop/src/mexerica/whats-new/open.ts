export const OPEN_WHATS_NEW = 'mexerica:open-whats-new'

/** Every version, at the newest one: what the Help menu opens. */
export const openWhatsNew = () => window.dispatchEvent(new Event(OPEN_WHATS_NEW))
