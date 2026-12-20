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
        "mexerica-engine" -> if (RuntimeEngine.enabled) builtInName() else Words(R.string.storetext_runtime_unknown)
        "opencode" -> if (RuntimeEngine.enabled) "OpenCode" else builtInName()
        "antigravity" -> "Antigravity"; "hermes" -> "Hermes Agent"; "dsh" -> "DeepSeek Harness"; "pi" -> "Pi"; "cursor" -> "Cursor"; "codebuddy" -> "CodeBuddy"; "minimax" -> "MiniMax Code"; "custom" -> "Custom ACP"; "maritaca" -> "Maritaca"; "openrouter" -> "OpenRouter"; "nuphos" -> "Mexerica"
        null, "" -> Words(R.string.agent_runtime); else -> Words(R.string.storetext_runtime_unknown)
    }
    fun detail(provider: String?, instance: String?): String =
        listOf(name(provider), instance?.let(::shown)?.takeIf { it.isNotBlank() && it != name(provider) }).filterNotNull().joinToString(" · ")
    /** The engine that comes with the app, by the name people see in their language. */
    fun builtInName(): String = Words(R.string.mexerica_engine_builtin_name)
    /** A name the server saved before the engine was renamed on screen ("Mexerica Engine", "Mexerica Engine 2")
     *  reads as the built-in AI's; any other name is left as it is. */
    fun shown(label: String): String =
        SAVED_ENGINE_NAME.matchEntire(label)?.let { builtInName() + it.groupValues[1] } ?: label
    private val SAVED_ENGINE_NAME = Regex("""Mexerica Engine( \d+)?""")
    fun originalColor(provider: String?) = provider == "claude-code" || provider == "maritaca" || provider == "openrouter"
}
