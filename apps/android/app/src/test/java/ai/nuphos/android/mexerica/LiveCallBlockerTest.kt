package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.LiveCallChoice
import ai.nuphos.android.mexerica.voice.LiveCallChoice.Blocker
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class LiveCallBlockerTest {
    private val relay = VoiceCapabilities.Relay(listOf("openai", "google"), 900, listOf(60), 1)
    private val offer = VoiceCapabilities(emptyList(), listOf("openai", "google"), emptyList(), emptyList(), emptyList(), 1800, 60, relay = relay)
    private val openai = VoiceKey("openai", "abcd", true)

    @Test fun aServerWithoutLiveVoiceSaysSoBeforeAnyKey() {
        assertEquals(Blocker.Off, LiveCallChoice.blocker(offer.copy(relay = null), listOf(openai)))
        assertEquals(Blocker.Off, LiveCallChoice.blocker(offer.copy(relay = relay.copy(providers = listOf("xai"))), listOf(openai)))
        assertEquals(Blocker.Off, LiveCallChoice.blocker(null, null))
    }

    @Test fun keysNotReadYetAreNeverTakenAsNoKey() {
        assertEquals(Blocker.KeysUnread, LiveCallChoice.blocker(offer, null))
    }

    @Test fun withoutAWorkingKeyForAnOfferedProviderAKeyIsMissing() {
        assertEquals(Blocker.Key, LiveCallChoice.blocker(offer, emptyList()))
        assertEquals(Blocker.Key, LiveCallChoice.blocker(offer, listOf(openai.copy(working = false))))
        assertEquals(Blocker.Key, LiveCallChoice.blocker(offer, listOf(VoiceKey("xai", "abcd", true))))
    }

    @Test fun aWorkingGoogleKeyOnAServerWithoutGeminiTermsIsAskedForAKeyOnlyWhereAnotherProviderIsOffered() {
        val google = VoiceKey("google", "abcd", true)
        val noTerms = offer.copy(relay = relay.copy(geminiTerms = null))
        assertEquals(Blocker.Key, LiveCallChoice.blocker(noTerms, listOf(google)))
        assertEquals(Blocker.Off, LiveCallChoice.blocker(noTerms.copy(relay = noTerms.relay!!.copy(providers = listOf("google"))), listOf(google)))
        assertEquals(Blocker.Key, LiveCallChoice.blocker(noTerms, listOf(google.copy(working = false))))
        assertNull(LiveCallChoice.blocker(noTerms, listOf(google, openai)))
    }

    @Test fun aWorkingKeyForAnOfferedProviderLetsTheCallStart() {
        assertNull(LiveCallChoice.blocker(offer, listOf(openai)))
        assertNull(LiveCallChoice.blocker(offer, listOf(VoiceKey("google", "abcd", true))))
    }
}
