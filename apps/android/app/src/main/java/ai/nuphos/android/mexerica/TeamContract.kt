package ai.nuphos.android.mexerica

import ai.nuphos.android.data.JsonValue

/** What an administrator reads about a team connection: who may use it, the list's revision to save against, who connected it. */
data class TeamAdmin(val memberAllowList: List<String>, val listRevision: Long, val authorizedBy: String?)

/**
 * A team connection (MEP-96), as Desktop's `team-contract.ts` reads it. [stopped] is one whose connecting member left the
 * team. [viewerIsOwner] and [fromShare] come from a newer server; an older one sends neither and both read false.
 */
data class TeamConnection(
    val connection: CatalogConnection,
    val stopped: Boolean,
    val admin: TeamAdmin?,
    val viewerIsOwner: Boolean = false,
    val fromShare: Boolean = false,
) {
    val id: String get() = connection.id
}

data class SharePreview(val name: String?, val number: Long, val displayName: String, val nameAvailable: Boolean, val revision: Long)

/** A member's own connection offered to the team, with the name and number it will take there. */
data class ShareRequest(
    val connectionId: String,
    val requestedBy: String,
    val toolkit: String,
    val serviceName: String,
    val identity: String?,
    val preview: SharePreview,
)

/** The screens the server announced: nothing new is drawn or asked on a server without them (MEP-52). */
data class TeamScreens(val team: Boolean, val shares: Boolean)

/** How a team change was refused, by the code the server documents; anything else is [Failed]. */
enum class TeamError { ListChanged, MemberUnknown, Changed, NameUnavailable, Limit, Forbidden, Gone, Unavailable, Failed }

object TeamContract {
    fun screens(capabilities: CatalogCapabilities?): TeamScreens {
        val team = capabilities?.connections == true && capabilities.teamConnections
        return TeamScreens(team, team && capabilities?.shareRequests == true)
    }

    private fun count(value: JsonValue?): Long? = value?.numberValue?.takeIf { it >= 0 && it == Math.floor(it) && it <= 9_007_199_254_740_991.0 }?.toLong()

    fun parseConnection(row: JsonValue?): TeamConnection? {
        val base = ChatConnectContract.parseConnection(row) ?: return null
        val json = row as JsonValue.Obj
        val list = json["memberAllowList"]?.arrayValue
        val revision = count(json["listRevision"])
        val admin = if (list != null && revision != null) TeamAdmin(list.mapNotNull { it.stringValue }, revision, json["authorizedBy"]?.stringValue) else null
        return TeamConnection(base, json["orphanedAt"]?.stringValue != null, admin,
            viewerIsOwner = json["viewerIsOwner"]?.boolValue == true, fromShare = json["fromShare"]?.boolValue == true)
    }

    /** Version 1 of the team list; any other version reads as "none". */
    fun parseConnections(body: JsonValue?): List<TeamConnection>? {
        if (body?.get("version")?.numberValue != 1.0) return null
        return body["connections"]?.arrayValue?.mapNotNull(::parseConnection)
    }

    fun parseRequest(row: JsonValue?): ShareRequest? {
        val json = row as? JsonValue.Obj ?: return null
        val preview = json["preview"] as? JsonValue.Obj ?: return null
        val connectionId = json["connectionId"]?.stringValue ?: return null
        val requestedBy = json["requestedBy"]?.stringValue ?: return null
        if (json["createdAt"]?.stringValue == null) return null
        val toolkit = json["toolkit"]?.stringValue ?: return null
        val serviceName = json["serviceName"]?.stringValue ?: return null
        val identity = json["identity"]
        if (identity != null && !identity.isNull && identity.stringValue == null) return null
        val name = preview["name"] ?: return null
        if (!name.isNull && name.stringValue == null) return null
        val number = count(preview["number"]) ?: return null
        val displayName = preview["displayName"]?.stringValue ?: return null
        val available = preview["nameAvailable"]?.boolValue ?: return null
        val revision = count(preview["revision"]) ?: return null
        val chosen = name.stringValue
        return ShareRequest(connectionId, requestedBy, toolkit, PluginsCopy.errorMessage(serviceName), identity?.stringValue,
            SharePreview(chosen, number, if (chosen == null) PluginsCopy.errorMessage(displayName) else displayName, available, revision))
    }

    /** Version 1 of the pending requests; any other version reads as "none". */
    fun parseRequests(body: JsonValue?): List<ShareRequest>? {
        if (body?.get("version")?.numberValue != 1.0) return null
        return body["requests"]?.arrayValue?.mapNotNull(::parseRequest)
    }

    /** A server or a team without team connections, or share requests, answers with one of these. */
    val UNAVAILABLE = setOf("composio_catalog_disabled", "composio_connections_disabled", "route_not_found", "not_found", "session_required",
        "composio_team_connections_disabled", "composio_share_requests_disabled")

    fun error(code: String?): TeamError = when (code) {
        "composio_team_list_changed" -> TeamError.ListChanged
        "composio_team_member_unknown" -> TeamError.MemberUnknown
        "connection_names_changed" -> TeamError.Changed
        "connection_name_unavailable" -> TeamError.NameUnavailable
        "composio_connection_limit" -> TeamError.Limit
        "forbidden" -> TeamError.Forbidden
        "connection_not_found", "composio_connection_not_found" -> TeamError.Gone
        "composio_team_connections_disabled", "composio_share_requests_disabled" -> TeamError.Unavailable
        else -> TeamError.Failed
    }

    /** An administrator's own view of a row; a member, or a row without the administrator's fields, gets none. */
    fun admin(row: TeamConnection, isAdmin: Boolean): TeamAdmin? = if (isAdmin) row.admin else null

    /** Reconnect is drawn for an administrator on a stopped connection, or one that needs it, of a service the plain sign-in reconnects. */
    fun canReconnect(row: TeamConnection, isAdmin: Boolean): Boolean =
        admin(row, isAdmin) != null && (row.stopped || row.connection.status == "needs_reconnect") &&
            ChatConnectContract.startRoute(row.connection.toolkit, null) == "start"

    /** The connection a Reconnect replaces: the same one on a server that reconnects in the team space, else a new one. */
    fun reconnectTarget(row: TeamConnection, capabilities: CatalogCapabilities?): String? =
        row.id.takeIf { capabilities?.teamReconnect == true }

    /**
     * "Make private": on a server that announces ownership, only for the member whose own connection was shared;
     * on an older one, for anyone who sees the row, and the server refuses whoever may not.
     */
    fun canMakePrivate(row: TeamConnection, capabilities: CatalogCapabilities?): Boolean {
        if (!screens(capabilities).shares || row.stopped) return false
        return capabilities?.teamOwnership != true || (row.viewerIsOwner && row.fromShare)
    }

    fun canRename(row: TeamConnection, isAdmin: Boolean, named: NamedConnection?): Boolean =
        admin(row, isAdmin) != null && !row.stopped && named?.editable == true

    /** The name typed when it differs from the request's own, else null, which approves with the name it came with. */
    fun chosenName(request: ShareRequest, typed: String): String? =
        typed.trim().takeIf { it.isNotEmpty() && it != (request.preview.name ?: "") }

    /** Approve waits while the name it would take is used in the team and no other was typed. */
    fun approveBlocked(request: ShareRequest, typed: String): Boolean = !request.preview.nameAvailable && chosenName(request, typed) == null
}
