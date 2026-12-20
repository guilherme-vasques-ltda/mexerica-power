package ai.nuphos.android.mexerica.removed

import ai.nuphos.android.R
import ai.nuphos.android.data.JsonValue
import ai.nuphos.android.model.Words

/**
 * A person whose account was deleted (MEP-1272). The server keeps their messages but anonymizes
 * them: the sender, an agent's `onBehalfOf`, a chat's owner and its participants carry
 * `removed: true` and the English "Removed person". The app shows its own label, in the app's
 * language, and a neutral face; an older server never sends the flag and nothing changes.
 */
object RemovedPerson {
    val label: String get() = Words(R.string.mexerica_removed_person)

    /** Only an exact `true`. */
    fun isRemoved(person: JsonValue?): Boolean = person?.get("removed")?.boolValue == true

    /** The name to show for a sender in message metadata. */
    fun name(person: JsonValue?): String? = if (isRemoved(person)) label else person?.get("displayName")?.stringValue
}
