package ai.nuphos.android.mexerica.projects

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * The order each person gave a team's projects and the ones they pinned, kept on this device. Pinned projects come
 * first; a project nobody placed yet follows the placed ones, as the server lists it.
 */
@Stable
class ProjectOrder(private val prefs: SharedPreferences?) {
    @Serializable
    data class Saved(val order: List<String> = emptyList(), val pinned: List<String> = emptyList())

    private var teams by mutableStateOf(
        prefs?.getString(KEY, null)?.let { runCatching { Json.decodeFromString<Map<String, Saved>>(it) }.getOrNull() }.orEmpty())

    fun isPinned(id: String, team: String) = teams[team]?.pinned?.contains(id) == true

    fun arrange(projects: List<ServerProject>, team: String): List<ServerProject> = arrange(projects, teams[team] ?: Saved()) { it.id }

    /** Pins or unpins [id]. A pin goes after the ones already pinned. */
    fun togglePin(id: String, team: String) = change(team) { it.copy(pinned = if (id in it.pinned) it.pinned - id else it.pinned + id) }

    /** Keeps [ids], the whole list as the person left it. The pinned ones stay first among themselves. */
    fun place(ids: List<String>, team: String) = change(team) { Saved(ids, ids.filter(it.pinned::contains)) }

    private fun change(team: String, block: (Saved) -> Saved) {
        teams = teams + (team to block(teams[team] ?: Saved()))
        prefs?.edit()?.putString(KEY, Json.encodeToString(teams))?.apply()
    }

    companion object {
        private const val KEY = "projects_order"

        @Volatile
        private var instance: ProjectOrder? = null

        fun shared(context: Context): ProjectOrder = instance ?: synchronized(this) {
            instance ?: ProjectOrder(context.applicationContext.getSharedPreferences("mexerica_home", Context.MODE_PRIVATE)).also { instance = it }
        }

        fun <T> arrange(items: List<T>, saved: Saved, id: (T) -> String): List<T> {
            fun place(list: List<String>, item: T) = list.indexOf(id(item)).let { if (it < 0) Int.MAX_VALUE else it }
            return items.sortedWith(compareBy({ place(saved.pinned, it) }, { place(saved.order, it) }))
        }
    }
}
