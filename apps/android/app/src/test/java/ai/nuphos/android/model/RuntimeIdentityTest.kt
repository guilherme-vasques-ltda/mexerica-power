// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import org.junit.Assert.*
import org.junit.Test

class RuntimeIdentityTest {
    @Test fun unknownNeverImpersonatesAProvider() {
        listOf(null, "", "future-provider").forEach { assertNull(RuntimeIdentity.logo(it)) }
        assertEquals("Unknown runtime", RuntimeIdentity.name("future-provider"))
        assertEquals("Runtime", RuntimeIdentity.name(null))
    }
    @Test fun namesRemainIndependentOfInstanceAndHost() {
        assertEquals("Codex", RuntimeIdentity.detail("codex", "Codex"))
        assertEquals("Codex · Studio laptop", RuntimeIdentity.detail("codex", "Studio laptop"))
        assertEquals("Built-in AI · Claude", RuntimeIdentity.detail("opencode", "Claude"))
        assertEquals("Built-in AI", RuntimeIdentity.detail("opencode", "Mexerica Engine"))
        assertEquals(RuntimeIdentity.name("unknown"), RuntimeIdentity.name("mexerica-engine"))
        assertEquals(listOf("openai", "claude", "grok", "opencode", "antigravity", "deepseek", "hermes", "pi", "cursor", "codebuddy", "minimax"),
            listOf("codex", "claude-code", "grok", "opencode", "antigravity", "dsh", "hermes", "pi", "cursor", "codebuddy", "minimax").map(RuntimeIdentity::logo))
        assertEquals("DeepSeek Harness", RuntimeIdentity.name("dsh"))
        assertEquals("Custom ACP", RuntimeIdentity.name("custom"))
        assertTrue(RuntimeIdentity.originalColor("claude-code"))
        assertFalse(RuntimeIdentity.originalColor("antigravity"))
        assertFalse(RuntimeIdentity.originalColor("codex"))
    }
    @Test fun namesTheServerSavedForTheEngineReadAsTheBuiltInAi() {
        assertEquals("Built-in AI", RuntimeIdentity.shown("Mexerica Engine"))
        assertEquals("Built-in AI 2", RuntimeIdentity.shown("Mexerica Engine 2"))
        assertEquals("Mexerica Engineering", RuntimeIdentity.shown("Mexerica Engineering"))
        assertEquals("Mexerica Engine spare", RuntimeIdentity.shown("Mexerica Engine spare"))
        assertEquals("Studio", RuntimeIdentity.shown("Studio"))
    }
}
