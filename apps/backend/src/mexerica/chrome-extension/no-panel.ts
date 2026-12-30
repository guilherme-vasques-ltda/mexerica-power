// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/** What the Bot does instead. Only the person can open the panel: Chrome asks for their click. */
export const NO_PANEL =
  'If you have `skyberga_steps` and a Skyberga session is open, do it there without asking, with `open_url` and the controls of the page in front, signed in as the person. It works on the tab they see: say so in your answer. Leave pages the person took control of. ' +
  'Otherwise, or for a tab behind, ask them to open the Mexerica side panel in Chrome, then check `op: "status"`.'

export const noPanel = (linkId?: string) =>
  linkId
    ? `Chrome extension panel ${linkId} is not connected. Call chrome_extension with op: "status" to see active panels.`
    : `No Mexerica side panel is open in the person's Chrome, or they do not have the extension. ${NO_PANEL}`
