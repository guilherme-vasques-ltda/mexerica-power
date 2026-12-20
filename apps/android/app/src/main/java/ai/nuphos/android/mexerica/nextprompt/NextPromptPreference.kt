package ai.nuphos.android.mexerica.nextprompt

import android.content.Context
import androidx.compose.runtime.mutableIntStateOf

object NextPromptPreference {
    private val changes = mutableIntStateOf(0)

    fun shows(context: Context, account: String?): Boolean {
        changes.intValue
        return account == null || !context.getSharedPreferences("mexerica.nextPrompt", Context.MODE_PRIVATE)
            .getBoolean("hidden.$account", false)
    }

    fun setShows(context: Context, account: String, show: Boolean) {
        context.getSharedPreferences("mexerica.nextPrompt", Context.MODE_PRIVATE)
            .edit().putBoolean("hidden.$account", !show).apply()
        changes.intValue++
    }
}
