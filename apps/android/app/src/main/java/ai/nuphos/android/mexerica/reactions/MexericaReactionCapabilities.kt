package ai.nuphos.android.mexerica.reactions

import ai.nuphos.android.data.JsonValue

/**
 * What the server announces on `/agent/mexerica-reactions/capabilities`. Each key is present only
 * when on; an older server answers 404, and that or anything unreadable leaves both parts off.
 */
data class MexericaReactionCapabilities(
    val reactions: Boolean = false,
    val botReactionsSetting: Boolean = false,
) {
    companion object {
        val OFF = MexericaReactionCapabilities()

        fun decode(data: String?): MexericaReactionCapabilities {
            val json = data?.let { JsonValue.parse(it) }?.takeIf { it is JsonValue.Obj } ?: return OFF
            return MexericaReactionCapabilities(
                reactions = json["reactions"]?.boolValue == true,
                botReactionsSetting = json["botReactionsSetting"]?.boolValue == true,
            )
        }
    }
}

object MexericaBotReactions {
    /** The person's bot reactions setting: on unless the server says `false`. */
    fun decode(data: String?): Boolean =
        data?.let { JsonValue.parse(it) }?.get("botReactions")?.boolValue != false
}
