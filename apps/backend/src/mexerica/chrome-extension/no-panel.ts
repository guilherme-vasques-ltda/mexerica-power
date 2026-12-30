// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** What the Bot does instead. Only the person can open the panel: Chrome asks for their click. */
export const NO_PANEL =
  'If you have `skyberga_steps` and a Skyberga session is open, do not stop to ask: do it there, with `open_url` and the controls of the page in front, signed in as the person already is. It works on the tab they see, so say so in your answer. Never work there in a page the person took control of. ' +
  'Otherwise, or when it needs a tab behind, ask the person to open the Mexerica side panel in Chrome, then check `op: "status"`.'

export const noPanel = (linkId?: string) =>
  linkId
    ? `Chrome extension panel ${linkId} is not connected. Call chrome_extension with op: "status" to see active panels.`
    : `No Mexerica side panel is open in the person's Chrome, or they do not have the extension. ${NO_PANEL}`
