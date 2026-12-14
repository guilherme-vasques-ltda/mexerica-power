// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import ai.nuphos.android.R
import ai.nuphos.android.mexerica.RuntimeEngine

object RuntimeIdentity {
    fun logo(provider: String?): String? = when (provider) {
        "codex" -> "openai"; "claude-code" -> "claude"; "grok" -> "grok"
        "opencode" -> "opencode"; "antigravity" -> "antigravity"; "dsh" -> "deepseek"
        "hermes" -> "hermes"; "pi" -> "pi"; "cursor" -> "cursor"; "codebuddy" -> "codebuddy"; "minimax" -> "minimax"; "maritaca" -> "maritaca"; "openrouter" -> "openrouter"; else -> null
    }
    fun name(provider: String?): String = when (provider) {
        "codex" -> "Codex"; "claude-code" -> "Claude Code"; "grok" -> "Grok Build"
        "mexerica-engine" -> if (RuntimeEngine.enabled) "Mexerica Engine" else Words(R.string.storetext_runtime_unknown)
        "opencode" -> if (RuntimeEngine.enabled) "OpenCode" else "Mexerica Engine"
        "antigravity" -> "Antigravity"; "hermes" -> "Hermes Agent"; "dsh" -> "DeepSeek Harness"; "pi" -> "Pi"; "cursor" -> "Cursor"; "codebuddy" -> "CodeBuddy"; "minimax" -> "MiniMax Code"; "custom" -> "Custom ACP"; "maritaca" -> "Maritaca"; "openrouter" -> "OpenRouter"; "nuphos" -> "Mexerica"
        null, "" -> Words(R.string.agent_runtime); else -> Words(R.string.storetext_runtime_unknown)
    }
    fun detail(provider: String?, instance: String?): String =
        listOf(name(provider), instance?.takeIf { it.isNotBlank() && it != name(provider) }).filterNotNull().joinToString(" · ")
    fun originalColor(provider: String?) = provider == "claude-code" || provider == "maritaca" || provider == "openrouter"
}
