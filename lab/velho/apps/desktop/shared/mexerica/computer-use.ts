/** This computer's computer use (MEP-1077): a bot used it lately, and whether the person paused it. */
export type ComputerUseState = { paused: boolean; active: boolean }

/**
 * How free the person's own Bots are on this computer (MEP-1241). Each is a switch the owner
 * may turn back: browsers off limits, a card before each app, resuming from the phone.
 */
export type ComputerPreferences = {
  /** Keyboard and Computer Use stay out of browsers. */
  avoidBrowsers: boolean
  /** The owner's own Bots ask on a card before each app they control. */
  askEachApp: boolean
  /** The owner may resume a pause from their phone, not only from this computer. */
  phoneResume: boolean
}

/** The bridge calls the Stop and Resume control adds to the Desktop window API. */
export type ComputerUseWindowApi = {
  mexericaComputerUse(): Promise<ComputerUseState>
  mexericaPauseComputerUse(): Promise<ComputerUseState>
  mexericaResumeComputerUse(): Promise<ComputerUseState>
  onMexericaComputerUse(cb: (state: ComputerUseState) => void): () => void
  /** Mexerica (MEP-1241): read and change how free the person's Bots are here. */
  mexericaComputerPreferences(): Promise<ComputerPreferences>
  mexericaSetComputerPreferences(next: Partial<ComputerPreferences>): Promise<ComputerPreferences>
}
