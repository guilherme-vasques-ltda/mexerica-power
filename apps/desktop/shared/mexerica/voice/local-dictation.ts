/** Dictation made by this computer, with a speech model downloaded when the person asks for it. */
export const LOCAL_DICTATION_PROBLEMS = ['download', 'checksum', 'space', 'other'] as const
export type LocalDictationProblem = (typeof LOCAL_DICTATION_PROBLEMS)[number]

export type LocalDictationStatus =
  /** This version of the app does not carry the speech engine. */
  | { state: 'off' }
  | { state: 'missing'; bytes: number; problem?: LocalDictationProblem }
  | { state: 'downloading'; bytes: number; done: number }
  | { state: 'ready'; bytes: number }

export const LOCAL_DICTATION_ACTIONS = ['download', 'cancel', 'remove'] as const
export type LocalDictationAction = (typeof LOCAL_DICTATION_ACTIONS)[number]

/** Absent in the browser, which has no engine. */
export type LocalDictationWindowApi = {
  mexericaLocalDictation?(action?: LocalDictationAction): Promise<LocalDictationStatus>
  /** `wav` is mono, 16-bit, 16 kHz. Nothing of it leaves this computer. */
  mexericaTranscribeLocally?(wav: Uint8Array): Promise<{ text: string; language: null }>
}
