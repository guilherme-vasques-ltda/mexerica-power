/** This computer's computer use (MEP-1077): a bot used it lately, and whether the person paused it. */
export type ComputerUseState = { paused: boolean; active: boolean }

/** The bridge calls the Stop and Resume control adds to the Desktop window API. */
export type ComputerUseWindowApi = {
  mexericaComputerUse(): Promise<ComputerUseState>
  mexericaPauseComputerUse(): Promise<ComputerUseState>
  mexericaResumeComputerUse(): Promise<ComputerUseState>
  onMexericaComputerUse(cb: (state: ComputerUseState) => void): () => void
}
