package ai.nuphos.android.mexerica

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceKeyTest
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.IOException

class VoiceKeyTestTest {
    @Test fun aTestSaysWhetherTheKeyWorksOrWhyItCouldNotBeTold() {
        assertEquals(true to R.string.mexerica_voice_key_works, VoiceKeyTest.outcome(Result.success(VoiceKey("openai", "WXYZ", true))))
        assertEquals(false to R.string.mexerica_voice_key_invalid, VoiceKeyTest.outcome(Result.success(VoiceKey("openai", "WXYZ", false))))
        assertEquals(false to R.string.mexerica_voice_key_limited, VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("voice_key_checks_limited", 429))))
        assertEquals(false to R.string.mexerica_voice_provider_limited, VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("voice_provider_limited", 429))))
        assertEquals(false to R.string.mexerica_voice_key_unreachable, VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("voice_provider_unreachable", 502))))
        // A code it does not know, or no answer at all: never the provider's own text.
        assertEquals(false to R.string.mexerica_voice_key_test_failed, VoiceKeyTest.outcome(Result.failure(VoiceApi.Refused("something_new"))))
        assertEquals(false to R.string.mexerica_voice_key_test_failed, VoiceKeyTest.outcome(Result.failure(IOException("offline"))))
    }

    @Test fun eachKeyPageHasItsOwnLabel() {
        assertEquals(R.string.mexerica_voice_key_get_openai, VoiceKeyTest.pageLabel("openai"))
        assertEquals(R.string.mexerica_voice_key_get_google, VoiceKeyTest.pageLabel("google"))
        assertEquals(R.string.mexerica_voice_key_get_xai, VoiceKeyTest.pageLabel("xai"))
    }
}
