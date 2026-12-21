package ai.nuphos.android.mexerica

import ai.nuphos.android.data.*
import ai.nuphos.android.session.NewRuntimeStore
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ConnectAiCardsTest {
    private val other = "Outra IA compatível"

    @Test fun signInOptionsMapToTheirCards() {
        assertEquals("maritaca", ConnectAiCards.option("mexerica-card:maritaca")?.id)
        assertEquals("other", ConnectAiCards.option("mexerica-card:other")?.id)
        assertNull(ConnectAiCards.option("openrouter"))
        assertNull(ConnectAiCards.option("mexerica-card:unknown"))
    }

    @Test fun everyProviderCardShowsALogoNotAnInitial() {
        val cards = ConnectAiCards.cards.filter { it.id != "other" }
        assertEquals(emptyList<String>(), cards.filter { it.initial != null }.map { it.id })
        assertEquals(listOf("maritaca.svg", "fireworks.svg", "glm.svg"), cards.mapNotNull { it.logo })
    }

    @Test fun aCardsRuntimeIsTheOpenCodeAddedUnderItsName() {
        assertEquals("kimi", ConnectAiCards.ofRuntime("opencode", "Kimi", other)?.id)
        assertEquals("glm", ConnectAiCards.ofRuntime("opencode", " GLM 2 ", other)?.id)
        assertEquals("other", ConnectAiCards.ofRuntime("opencode", "Outra IA compatível 3", other)?.id)
        assertNull(ConnectAiCards.ofRuntime("opencode", "OpenCode", other))
        assertNull(ConnectAiCards.ofRuntime("opencode", "Kimi work", other))
        assertNull(ConnectAiCards.ofRuntime("codex", "Kimi", other))
        assertNull(ConnectAiCards.ofRuntime("opencode", null, other))
    }

    @Test fun onlyACardsRuntimeAnswersItsOwnCardAndOnlyWhenOffered() {
        val card = ConnectAiCards.ofRuntime("opencode", "OpenRouter", other)
        val offered = listOf("mexerica-card:openrouter", "free", "openai")
        assertEquals("mexerica-card:openrouter", ConnectAiCards.answer(card, offered))
        assertNull(ConnectAiCards.answer(card, listOf("free", "openrouter")))
        assertNull(ConnectAiCards.answer(null, offered))
    }

    @Test fun aPiModelQuestionIsNotAnsweredByACard() {
        val pi = ConnectAiCards.ofRuntime("pi", "OpenRouter", other)
        assertNull(ConnectAiCards.answer(pi, listOf("mexerica-card:openrouter", "fixture-model")))
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test fun aCardAlwaysAddsItsOwnOpenCodeUnderAFreeCardName() = runTest {
        val host = RuntimeDevice("host", "Laptop", true, null, "unavailable", null, null, null, "manage")
        val existing = listOf(AgentRuntime("old", "opencode", "Maritaca AI", "active", "local", signedIn = false,
            local = RuntimeHost("host", "Laptop", true, "Maritaca AI")))
        val made = mutableListOf<Pair<String, String>>()
        val api = object : RuntimeCreationTransport {
            override suspend fun create(deviceId: String, provider: String, instanceId: String, label: String): CreatedRuntime {
                made += provider to label; return CreatedRuntime(instanceId, "made", label)
            }
            override suspend fun discard(deviceId: String, instanceId: String) {}
        }
        val store = NewRuntimeStore(api, this, host, { existing }, { true }, {}, {})
        store.chooseCard("Maritaca AI")
        assertEquals("opencode", store.provider)
        assertEquals("Maritaca AI 2", store.name)
        store.create(); advanceUntilIdle()
        assertEquals(listOf("opencode" to "Maritaca AI 2"), made)
        assertEquals("made", store.runtime?.id)
    }
}
