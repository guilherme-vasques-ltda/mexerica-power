package ai.nuphos.android.mexerica.compose

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

class ComposerSendKeyPreference private constructor(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("mexerica_composer", Context.MODE_PRIVATE)
    var mode by mutableStateOf(ComposerSendKeyMode.read(prefs.getString(KEY, null)))
        private set

    fun updateMode(value: ComposerSendKeyMode) {
        prefs.edit().putString(KEY, value.stored).apply()
        mode = value
    }

    companion object {
        private const val KEY = "mexerica.composerSendKey"
        @Volatile private var instance: ComposerSendKeyPreference? = null

        fun shared(context: Context): ComposerSendKeyPreference = instance ?: synchronized(this) {
            instance ?: ComposerSendKeyPreference(context).also { instance = it }
        }
    }
}
