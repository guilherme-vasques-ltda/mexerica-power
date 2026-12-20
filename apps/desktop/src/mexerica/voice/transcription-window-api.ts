import type { SavedKey } from './saved-keys'
import type {
  TranscriptionCapabilities,
  TranscriptionChoiceState,
  TranscriptionPreferenceChange,
  TranscriptionProvider,
  TranscriptionUsage,
} from './transcription'

/** Transcription keys, usage and the provider choice (MEP-944); none named is Mamute. Also the
 * notice Muse dictation needs (MEP-943). */
export type TranscriptionWindowApi = {
  mexericaTranscriptionCapabilities(): Promise<TranscriptionCapabilities | null>
  mexericaTranscriptionKeys(): Promise<SavedKey<TranscriptionProvider>[]>
  mexericaSaveTranscriptionKey(
    key: string,
    provider?: TranscriptionProvider,
  ): Promise<SavedKey<TranscriptionProvider>>
  mexericaTestTranscriptionKey(
    provider?: TranscriptionProvider,
  ): Promise<SavedKey<TranscriptionProvider>>
  mexericaRemoveTranscriptionKey(provider?: TranscriptionProvider): Promise<void>
  mexericaTranscriptionUsage(): Promise<TranscriptionUsage | null>
  mexericaTranscriptionPreference(): Promise<TranscriptionChoiceState | null>
  mexericaSaveTranscriptionPreference(
    change: TranscriptionPreferenceChange,
  ): Promise<TranscriptionChoiceState | null>
  /** Whether this account accepted the notice about Meta that Muse dictation needs. */
  mexericaMuseTerms(): Promise<{ version: number; accepted: boolean }>
  mexericaAcceptMuseTerms(version: number): Promise<{ version: number; accepted: boolean }>
  mexericaRevokeMuseTerms(): Promise<{ version: number; accepted: boolean }>
}
