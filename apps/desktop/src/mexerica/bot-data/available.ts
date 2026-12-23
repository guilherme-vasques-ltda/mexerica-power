/** Whether this app keeps Bots' records on the computer; the web version does not. */
export const keepsBotData = () => typeof window.api.mexericaBotData === 'function'
