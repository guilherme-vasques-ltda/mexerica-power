package ai.nuphos.android.mexerica

import ai.nuphos.android.mexerica.voice.ChosenVoiceTransport
import ai.nuphos.android.mexerica.voice.OnDeviceFailure
import ai.nuphos.android.mexerica.voice.OnDeviceSpeech
import ai.nuphos.android.mexerica.voice.VoiceApi
import ai.nuphos.android.mexerica.voice.VoiceCapabilities
import ai.nuphos.android.mexerica.voice.VoiceKey
import ai.nuphos.android.mexerica.voice.VoiceToText
import ai.nuphos.android.mexerica.voice.VoiceToTextFailure
import ai.nuphos.android.voice.Transcript
import ai.nuphos.android.voice.WhisperTransport
import android.speech.SpeechRecognizer
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.io.File
import java.util.Locale

class VoiceToTextDeviceTest {
    private val offer = VoiceCapabilities(emptyList(), listOf("openai"), emptyList(), emptyList(), listOf("openai"), 1800, 60)
    private val keys = listOf(VoiceKey("openai", "WXYZ", true))

    private fun recording() = File.createTempFile("dictation", ".m4a").apply { writeBytes(byteArrayOf(0, 0, 0, 0x18)); deleteOnExit() }

    @Test fun thisPhonePickedIsNeitherAProviderNorALostPick() {
        assertNull(VoiceToText.provider(VoiceToText.DEVICE, offer, keys))
        assertFalse(VoiceToText.lost(VoiceToText.DEVICE, offer, keys))
        assertFalse(VoiceToText.lost(VoiceToText.DEVICE, null, emptyList()))
    }

    @Test fun androidNeverOffersThisPhoneEvenWhereItsRecognizerWouldAnswer() {
        assertFalse(OnDeviceSpeech.OFFERED)
        val saved = VoiceToText.offered(VoiceToText.DEVICE)
        assertNull(saved)
        assertEquals(VoiceToText.SERVER, VoiceToText.offered(VoiceToText.SERVER))
        assertEquals("openai", VoiceToText.offered("openai"))
        assertEquals(listOf(VoiceToText.SERVER, "openai"), VoiceToText.options(saved, OnDeviceSpeech.OFFERED, listOf("openai"), false))

        var recognized = 0
        var provider = 0
        val server = object : WhisperTransport {
            override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String) = Transcript("server", null)
        }
        val transport = ChosenVoiceTransport(
            server,
            { saved },
            { offer to emptyList() },
            { provider++; VoiceApi(it) },
            device = { recognized++; Transcript("Olá do celular", null) },
        )
        runBlocking { assertEquals(Transcript("server", null), transport.transcribe(recording(), "token", "team", "")) }
        assertEquals(listOf(0, 0), listOf(recognized, provider))
    }

    @Test fun thisPhoneTranscribesAloneAndNothingReachesTheServerOrAProvider() {
        var served = 0
        var offered = 0
        var provider = 0
        val server = object : WhisperTransport {
            override suspend fun transcribe(file: File, token: String, teamId: String, prompt: String): Transcript {
                served++
                return Transcript("server", null)
            }
        }
        var answer: suspend (File) -> Transcript? = { Transcript("Olá do celular", null) }
        val transport = ChosenVoiceTransport(
            server,
            { VoiceToText.DEVICE },
            { offered++; offer to keys },
            { provider++; VoiceApi(it) },
            explain = { code, _ -> code },
            device = { answer(it) },
        )

        runBlocking {
            assertEquals(Transcript("Olá do celular", null), transport.transcribe(recording(), "token", "team", "Mexerica"))
        }
        answer = { null }
        assertEquals(VoiceToText.DEVICE_UNAVAILABLE, assertThrows(VoiceToTextFailure::class.java) {
            runBlocking { transport.transcribe(recording(), "token", "team", "") }
        }.message)
        answer = { throw OnDeviceFailure(SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE) }
        assertEquals(VoiceToText.DEVICE_LANGUAGE, assertThrows(VoiceToTextFailure::class.java) {
            runBlocking { transport.transcribe(recording(), "token", "team", "") }
        }.message)
        answer = { throw OnDeviceFailure(SpeechRecognizer.ERROR_AUDIO) }
        assertEquals(VoiceToText.DEVICE_FAILED, assertThrows(VoiceToTextFailure::class.java) {
            runBlocking { transport.transcribe(recording(), "token", "team", "") }
        }.message)
        assertEquals(listOf(0, 0, 0), listOf(served, offered, provider))
    }

    @Test fun chineseIsNamedAsTheServerNamesItAndOtherLanguagesStayUnnamed() {
        assertEquals("chinese", OnDeviceSpeech.spoken(Locale.forLanguageTag("zh-CN")))
        assertEquals("chinese", OnDeviceSpeech.spoken(Locale.forLanguageTag("zh-Hant-TW")))
        assertEquals("chinese", OnDeviceSpeech.spoken(Locale.forLanguageTag("yue-HK")))
        assertNull(OnDeviceSpeech.spoken(Locale.forLanguageTag("pt-BR")))
        assertNull(OnDeviceSpeech.spoken(Locale.forLanguageTag("en-US")))
        assertNull(OnDeviceSpeech.spoken(Locale.forLanguageTag("ja-JP")))
    }

    @Test fun whatEachSegmentHeardIsJoinedWithoutTheEmptyOnes() {
        assertEquals("Olá tudo bem?", OnDeviceSpeech.joined(listOf(" Olá ", "", "  ", "tudo bem?")))
        assertEquals("", OnDeviceSpeech.joined(emptyList()))
    }

    @Test fun aCaptureThatStartsDuringRecognitionMeansTheMicrophoneOpened() {
        assertEquals(false, OnDeviceSpeech.openedMicrophone(setOf(7), listOf(7)))
        assertEquals(false, OnDeviceSpeech.openedMicrophone(setOf(7), emptyList()))
        assertEquals(true, OnDeviceSpeech.openedMicrophone(emptySet(), listOf(9)))
        assertEquals(true, OnDeviceSpeech.openedMicrophone(setOf(7), listOf(7, 9)))
    }
}
