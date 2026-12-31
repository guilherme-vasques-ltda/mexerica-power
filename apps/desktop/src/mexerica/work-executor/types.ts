/** What the server says about who ran a stage. An older server sends none of it. */
export type AskedSetting = { value: string; source: 'chosen' | 'inherited'; applied: boolean }

export type WorkExecution = {
  asked?: {
    at: string
    agentChosen: boolean
    runtimeLabel?: string
    model?: AskedSetting
    effort?: AskedSetting
    fast?: AskedSetting
  }
  lastTurn?: {
    at: string
    ended: 'normal' | 'interrupted' | 'failed'
    runtimeLabel?: string
    /** Null when the connection reported no model. */
    models: string[] | null
    /** Only `responded` names the model that answered; absent reads as `configured`. */
    modelSource?: 'responded' | 'configured'
    comparison?: 'same' | 'different' | 'unknown'
    repicked?: true
  }
}
