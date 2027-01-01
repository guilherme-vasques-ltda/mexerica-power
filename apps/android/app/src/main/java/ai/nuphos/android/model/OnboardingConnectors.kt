// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
package ai.nuphos.android.model

import androidx.annotation.StringRes
import ai.nuphos.android.R

/**
 * The tools the onboarding tour offers and what the first Bot's chat does with each, in one table,
 * as iOS `OnboardingConnectors`. The tour shows only the tools the phone can finish connecting
 * ([tourGroups]), so every pick gets a Connect button in the first chat ([connectable]).
 */
object OnboardingConnectors {
    enum class Kind {
        /** The member's own account, a Personal Credential selected by its provider name. */
        Personal,

        /** A team connector, by its [ConnectorProvider.key]. */
        Team,
    }

    /**
     * [darkLogo]: whether assets/connector-logos has a dark variant. [task] is what the Bot
     * offers once it is connected, for the greeting; [instruction] is the same task for its instructions;
     * [tryPrompt] asks for it when Try is tapped, in the chat's language.
     */
    class Tool(
        val key: String,
        val title: String,
        @StringRes val group: Int,
        val kind: Kind,
        @StringRes val task: Int,
        val instruction: String,
        @StringRes val tryPrompt: Int,
        val darkLogo: Boolean = false,
    )

    /** Every tool the tour can offer, in iOS's table order (Desktop's categories, personal first). */
    val tools = listOf(
        Tool("gmail", "Gmail", R.string.onboarding_tools_personal, Kind.Personal,
            R.string.onboarding_task_gmail, "sum up their three most recent emails without sending anything",
            R.string.onboarding_try_prompt_gmail),
        Tool("google-drive", "Google Drive", R.string.onboarding_tools_personal, Kind.Personal,
            R.string.onboarding_task_google_drive, "list up to three files they edited recently without changing anything",
            R.string.onboarding_try_prompt_google_drive),
        Tool("google-calendar", "Google Calendar", R.string.onboarding_tools_personal, Kind.Personal,
            R.string.onboarding_task_google_calendar, "list their next three events without changing anything",
            R.string.onboarding_try_prompt_google_calendar),
        Tool("linear", "Linear", R.string.onboarding_tools_projects, Kind.Team,
            R.string.onboarding_task_linear, "list up to three of their open issues",
            R.string.onboarding_try_prompt_linear),
        Tool("jira", "Jira", R.string.onboarding_tools_projects, Kind.Team,
            R.string.onboarding_task_jira, "list up to three tickets assigned to them",
            R.string.onboarding_try_prompt_jira),
        Tool("asana", "Asana", R.string.onboarding_tools_projects, Kind.Team,
            R.string.onboarding_task_asana, "list up to three of their open tasks",
            R.string.onboarding_try_prompt_asana),
        Tool("trello", "Trello", R.string.onboarding_tools_projects, Kind.Team,
            R.string.onboarding_task_trello, "sum up up to three cards on their boards",
            R.string.onboarding_try_prompt_trello),
        Tool("plaud", "Plaud", R.string.onboarding_tools_docs, Kind.Team,
            R.string.onboarding_task_plaud, "sum up their most recent recording",
            R.string.onboarding_try_prompt_plaud),
        Tool("github", "GitHub", R.string.onboarding_tools_code, Kind.Team,
            R.string.onboarding_task_github,
            "list up to three recent pull requests or issues that need their attention",
            R.string.onboarding_try_prompt_github, darkLogo = true),
        Tool("sentry", "Sentry", R.string.onboarding_tools_monitoring, Kind.Team,
            R.string.onboarding_task_sentry, "list up to three recent unresolved errors",
            R.string.onboarding_try_prompt_sentry),
    )

    fun tool(key: String) = tools.firstOrNull { it.key == key }

    /**
     * Whether the phone can finish connecting [tool] by itself: a team connector bound by signing in
     * (OAuth or the GitHub App) whose selection key the server answers, or the member's own account
     * (Gmail, Google Drive, Google Calendar), which [ai.nuphos.android.session.ConnectorsStore.startPersonal]
     * signs in to.
     */
    fun isConnectable(tool: Tool, connectKeys: Map<String, String> = CredentialCatalog.CONNECT_KEYS): Boolean = when (tool.kind) {
        Kind.Personal -> true
        Kind.Team -> {
            val connector = ConnectorCatalog.named(tool.key)
            connectKeys[tool.key] != null && connector != null && (connector.oauth || tool.key == "github")
        }
    }

    /** The tools the tour offers, grouped in order. Only ones the phone can connect are listed. */
    fun tourGroups(connectKeys: Map<String, String> = CredentialCatalog.CONNECT_KEYS): List<Pair<Int, List<Tool>>> {
        val groups = mutableListOf<Pair<Int, MutableList<Tool>>>()
        for (tool in tools.filter { isConnectable(it, connectKeys) }) {
            if (groups.lastOrNull()?.first == tool.group) groups.last().second.add(tool)
            else groups.add(tool.group to mutableListOf(tool))
        }
        return groups
    }

    /** The picked keys the first chat offers a Connect button for, in the table's order. */
    fun connectable(picks: List<String>, connectKeys: Map<String, String> = CredentialCatalog.CONNECT_KEYS): List<Tool> =
        tools.filter { it.key in picks && isConnectable(it, connectKeys) }

    /**
     * The first message, in the app's language: that the Box is a trial, then what to do first.
     * Every picked tool is named; the first one's task is the example.
     */
    fun greeting(connectors: List<Tool>): String {
        val first = connectors.firstOrNull()
        return listOfNotNull(
            Words(R.string.onboarding_greeting_box),
            Words(R.string.onboarding_greeting_trial),
            if (first == null) Words(R.string.onboarding_greeting_ask)
            else Words(R.string.onboarding_greeting_picked, connectors.joinToString(", ") { it.title }, Words(first.task)),
            if (connectors.any { it.kind == Kind.Personal }) Words(R.string.onboarding_greeting_google) else null,
        ).joinToString("\n\n")
    }

    /** The onboarding part of the Bot's instructions, after its language and the template's own. */
    fun instructions(connectors: List<Tool>): String {
        val selected = connectors.joinToString(", ") { "${it.title} (${it.key})" }
        val lines = mutableListOf(
            "Android onboarding:",
            "The user has a temporary starter Box with free AI trial credit. Do not quote a dollar amount or push them to connect their own subscription or computer before trying it.",
            "Connector interests: ${selected.ifEmpty { "none selected" }}.",
            "These are interests only. The Android onboarding chat offers buttons that start authorization and give this Bot access. If they ask to connect an onboarding connector, point them to its button and wait for confirmation. Never claim access until verified.",
        )
        if (connectors.isEmpty()) {
            lines += "No connector was selected, so offer a small task first, and mention they can connect tools such as their email, calendar or issue tracker later if they want."
        } else {
            lines += "They picked these during onboarding, so open by offering to connect one of them with its button, even when their first message is only a greeting. Keep offering until one is connected or they say no."
            lines += "Small read-only first tasks for what they picked: ${connectors.joinToString("; ") { "${it.title}: ${it.instruction}" }}."
            val google = connectors.filter { it.kind == Kind.Personal }.map { it.title }
            if (google.isNotEmpty()) lines += "${google.joinToString(", ")} use their own Google account (a Personal Credential, not a team connector)."
            lines += "Once a connector is connected and selected, start with a small read-only task, and never send, delete or change anything in it without their explicit confirmation."
        }
        lines += "Bring up their own subscription or computer when they want to continue beyond the trial. Use the Bot’s current name."
        return lines.joinToString("\n")
    }
}
