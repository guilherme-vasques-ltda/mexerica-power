package ai.nuphos.android.mexerica

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import ai.nuphos.android.R

/** What the chat shows for a tool call: a plain label in the app's language, never `mcp__<server>__<tool>`. */
internal object ToolLabels {
    private val mcpTool = Regex("^(?:mcp__.+?__|nuphos-[\\w-]+: )(.+)$")
    private val internal = Regex("^(?:select:)?(?:mcp__nuphos-|nuphos-[\\w-]+: )")

    @StringRes
    private fun resource(tool: String): Int? = when (tool) {
        "rename_conversation" -> R.string.mx_tool_rename_conversation
        "list_recent_conversations" -> R.string.mx_tool_list_recent_conversations
        "read_conversation" -> R.string.mx_tool_read_conversation
        "update_self" -> R.string.mx_tool_update_self
        "create_bot" -> R.string.mx_tool_create_bot
        "send_attachments" -> R.string.mx_tool_send_attachments
        "transcribe_media" -> R.string.mx_tool_transcribe_media
        "translate_text" -> R.string.mx_tool_translate_text
        "method_propose" -> R.string.mx_tool_method_propose
        "read_bot_package" -> R.string.mx_tool_read_bot_package
        "render_ui" -> R.string.mx_tool_render_ui
        "linear_accounts" -> R.string.mexerica_tool_linear_accounts
        "linear_search_issues" -> R.string.mexerica_tool_linear_search_issues
        "linear_get_issue" -> R.string.mexerica_tool_linear_get_issue
        "linear_list_comments" -> R.string.mexerica_tool_linear_list_comments
        "linear_my_issues" -> R.string.mexerica_tool_linear_my_issues
        "linear_team_context" -> R.string.mexerica_tool_linear_team_context
        "linear_list_projects" -> R.string.mexerica_tool_linear_list_projects
        "linear_get_project" -> R.string.mexerica_tool_linear_get_project
        "linear_list_cycles" -> R.string.mexerica_tool_linear_list_cycles
        "linear_create_issue" -> R.string.mexerica_tool_linear_create_issue
        "linear_create_label" -> R.string.mexerica_tool_linear_create_label
        "linear_project_update" -> R.string.mexerica_tool_linear_project_update
        "linear_comment" -> R.string.mexerica_tool_linear_comment
        "linear_update_issue" -> R.string.mexerica_tool_linear_update_issue
        "linear_set_status" -> R.string.mexerica_tool_linear_set_status
        "linear_set_labels" -> R.string.mexerica_tool_linear_set_labels
        "linear_set_cycle_project" -> R.string.mexerica_tool_linear_set_cycle_project
        "linear_link_pr" -> R.string.mexerica_tool_linear_link_pr
        "linear_relate_issues" -> R.string.mexerica_tool_linear_relate_issues
        "linear_link_conversation" -> R.string.mexerica_tool_linear_link_conversation
        "todoist_projects" -> R.string.mexerica_tool_todoist_projects
        "todoist_sections" -> R.string.mexerica_tool_todoist_sections
        "todoist_tasks" -> R.string.mexerica_tool_todoist_tasks
        "todoist_task" -> R.string.mexerica_tool_todoist_task
        "todoist_completed" -> R.string.mexerica_tool_todoist_completed
        "todoist_create_task" -> R.string.mexerica_tool_todoist_create_task
        "todoist_edit_task" -> R.string.mexerica_tool_todoist_edit_task
        "todoist_complete_task" -> R.string.mexerica_tool_todoist_complete_task
        "todoist_reopen_task" -> R.string.mexerica_tool_todoist_reopen_task
        "todoist_move_task" -> R.string.mexerica_tool_todoist_move_task
        "todoist_delete_task" -> R.string.mexerica_tool_todoist_delete_task
        "confluence_confirm" -> R.string.mexerica_tool_confluence_confirm
        "googlesheets_confirm" -> R.string.mexerica_tool_googlesheets_confirm
        "treg_call" -> R.string.mexerica_tool_treg_call
        "treg_answer" -> R.string.mexerica_tool_treg_answer
        "answer_bot_topic_question" -> R.string.mexerica_tool_answer_bot_topic_question
        "archive_thread" -> R.string.mexerica_tool_archive_thread
        "automation_no_news" -> R.string.mexerica_tool_automation_no_news
        "berga_bots" -> R.string.mexerica_tool_berga_bots
        "berga_consult" -> R.string.mexerica_tool_berga_consult
        "berga_delegate" -> R.string.mexerica_tool_berga_delegate
        "berga_director_lessons" -> R.string.mexerica_tool_berga_director_lessons
        "berga_director_settings" -> R.string.mexerica_tool_berga_director_settings
        "berga_directory" -> R.string.mexerica_tool_berga_directory
        "berga_disk_space" -> R.string.mexerica_tool_berga_disk_space
        "berga_email_follow_up" -> R.string.mexerica_tool_berga_email_follow_up
        "berga_method" -> R.string.mexerica_tool_berga_method
        "berga_overview" -> R.string.mexerica_tool_berga_overview
        "berga_project_decision" -> R.string.mexerica_tool_berga_project_decision
        "berga_propose_bot" -> R.string.mexerica_tool_berga_propose_bot
        "berga_propose_loop_action" -> R.string.mexerica_tool_berga_propose_loop_action
        "berga_stop" -> R.string.mexerica_tool_berga_stop
        "berga_tower" -> R.string.mexerica_tool_berga_tower
        "bind_session_resource" -> R.string.mexerica_tool_bind_session_resource
        "bot_documents_create" -> R.string.mexerica_tool_bot_documents_create
        "bot_documents_list" -> R.string.mexerica_tool_bot_documents_list
        "bot_documents_patch" -> R.string.mexerica_tool_bot_documents_patch
        "bot_documents_read" -> R.string.mexerica_tool_bot_documents_read
        "bot_files_list" -> R.string.mexerica_tool_bot_files_list
        "bot_files_move" -> R.string.mexerica_tool_bot_files_move
        "bot_files_read_link" -> R.string.mexerica_tool_bot_files_read_link
        "bot_files_request_delete" -> R.string.mexerica_tool_bot_files_request_delete
        "bot_files_restore" -> R.string.mexerica_tool_bot_files_restore
        "bot_files_save" -> R.string.mexerica_tool_bot_files_save
        "bot_files_trash" -> R.string.mexerica_tool_bot_files_trash
        "calendar_create_event" -> R.string.mexerica_tool_calendar_create_event
        "calendar_delete_event" -> R.string.mexerica_tool_calendar_delete_event
        "calendar_events" -> R.string.mexerica_tool_calendar_events
        "calendar_sources" -> R.string.mexerica_tool_calendar_sources
        "calendar_update_event" -> R.string.mexerica_tool_calendar_update_event
        "calendly_accounts" -> R.string.mexerica_tool_calendly_accounts
        "calendly_available_times" -> R.string.mexerica_tool_calendly_available_times
        "calendly_book" -> R.string.mexerica_tool_calendly_book
        "calendly_cancel" -> R.string.mexerica_tool_calendly_cancel
        "calendly_event_types" -> R.string.mexerica_tool_calendly_event_types
        "calendly_events" -> R.string.mexerica_tool_calendly_events
        "calendly_meeting" -> R.string.mexerica_tool_calendly_meeting
        "calendly_no_show" -> R.string.mexerica_tool_calendly_no_show
        "calendly_reschedule" -> R.string.mexerica_tool_calendly_reschedule
        "calendly_single_use_link" -> R.string.mexerica_tool_calendly_single_use_link
        "cancel_bot_topic_question" -> R.string.mexerica_tool_cancel_bot_topic_question
        "channel_create" -> R.string.mexerica_tool_channel_create
        "channel_invite" -> R.string.mexerica_tool_channel_invite
        "channel_post" -> R.string.mexerica_tool_channel_post
        "channel_read" -> R.string.mexerica_tool_channel_read
        "check_automation_items" -> R.string.mexerica_tool_check_automation_items
        "check_mcp_connection" -> R.string.mexerica_tool_check_mcp_connection
        "chrome_extension" -> R.string.mexerica_tool_chrome_extension
        "conferir_conta" -> R.string.mexerica_tool_conferir_conta
        "confirm_destination" -> R.string.mexerica_tool_confirm_destination
        "contar_post" -> R.string.mexerica_tool_contar_post
        "create_box" -> R.string.mexerica_tool_create_box
        "create_connector" -> R.string.mexerica_tool_create_connector
        "create_thread" -> R.string.mexerica_tool_create_thread
        "desenhar_telas" -> R.string.mexerica_tool_desenhar_telas
        "drop_pack" -> R.string.mexerica_tool_drop_pack
        "fal_key_use" -> R.string.mexerica_tool_fal_key_use
        "get_credential" -> R.string.mexerica_tool_get_credential
        "get_kubeconfig" -> R.string.mexerica_tool_get_kubeconfig
        "image_create" -> R.string.mexerica_tool_image_create
        "lark_list_destinations" -> R.string.mexerica_tool_lark_list_destinations
        "lark_post" -> R.string.mexerica_tool_lark_post
        "list_agent_runtimes" -> R.string.mexerica_tool_list_agent_runtimes
        "list_boxes" -> R.string.mexerica_tool_list_boxes
        "list_credentials" -> R.string.mexerica_tool_list_credentials
        "list_session_resources" -> R.string.mexerica_tool_list_session_resources
        "list_tasks" -> R.string.mexerica_tool_list_tasks
        "list_user_decisions" -> R.string.mexerica_tool_list_user_decisions
        "listar_fotos" -> R.string.mexerica_tool_listar_fotos
        "local_browser" -> R.string.mexerica_tool_local_browser
        "local_cua" -> R.string.mexerica_tool_local_cua
        "local_download" -> R.string.mexerica_tool_local_download
        "local_exec" -> R.string.mexerica_tool_local_exec
        "local_terminal" -> R.string.mexerica_tool_local_terminal
        "local_upload" -> R.string.mexerica_tool_local_upload
        "loop_list" -> R.string.mexerica_tool_loop_list
        "loop_report" -> R.string.mexerica_tool_loop_report
        "loop_resolve" -> R.string.mexerica_tool_loop_resolve
        "loop_schedule" -> R.string.mexerica_tool_loop_schedule
        "mcp_call" -> R.string.mexerica_tool_mcp_call
        "mcp_search" -> R.string.mexerica_tool_mcp_search
        "meeting_chat" -> R.string.mexerica_tool_meeting_chat
        "meeting_join" -> R.string.mexerica_tool_meeting_join
        "meeting_leave" -> R.string.mexerica_tool_meeting_leave
        "meeting_speak" -> R.string.mexerica_tool_meeting_speak
        "meeting_transcript_read" -> R.string.mexerica_tool_meeting_transcript_read
        "memory_get" -> R.string.mexerica_tool_memory_get
        "message_react" -> R.string.mexerica_tool_message_react
        "method_search" -> R.string.mexerica_tool_method_search
        "mexerica_docs" -> R.string.mexerica_tool_mexerica_docs
        "mexerica_report_problem" -> R.string.mexerica_tool_mexerica_report_problem
        "mexerica_settings_propose" -> R.string.mexerica_tool_mexerica_settings_propose
        "mexerica_settings_read" -> R.string.mexerica_tool_mexerica_settings_read
        "notebook_save" -> R.string.mexerica_tool_notebook_save
        "notebook_search" -> R.string.mexerica_tool_notebook_search
        "nuphos_tool" -> R.string.mexerica_tool_nuphos_tool
        "one_time_check_propose" -> R.string.mexerica_tool_one_time_check_propose
        "otto_accounts" -> R.string.mexerica_tool_otto_accounts
        "otto_calendar" -> R.string.mexerica_tool_otto_calendar
        "otto_create_post" -> R.string.mexerica_tool_otto_create_post
        "otto_delete_draft" -> R.string.mexerica_tool_otto_delete_draft
        "otto_drafts" -> R.string.mexerica_tool_otto_drafts
        "otto_edit_post" -> R.string.mexerica_tool_otto_edit_post
        "otto_publish_now" -> R.string.mexerica_tool_otto_publish_now
        "otto_radar" -> R.string.mexerica_tool_otto_radar
        "otto_schedule" -> R.string.mexerica_tool_otto_schedule
        "otto_suggest_times" -> R.string.mexerica_tool_otto_suggest_times
        "otto_unschedule" -> R.string.mexerica_tool_otto_unschedule
        "personal_note_create" -> R.string.mexerica_tool_personal_note_create
        "personal_note_update" -> R.string.mexerica_tool_personal_note_update
        "personal_notes_find" -> R.string.mexerica_tool_personal_notes_find
        "personal_people_find" -> R.string.mexerica_tool_personal_people_find
        "personal_person_create" -> R.string.mexerica_tool_personal_person_create
        "personal_person_update" -> R.string.mexerica_tool_personal_person_update
        "personal_task_create" -> R.string.mexerica_tool_personal_task_create
        "personal_task_update" -> R.string.mexerica_tool_personal_task_update
        "personal_tasks_list" -> R.string.mexerica_tool_personal_tasks_list
        "plugin_destinations" -> R.string.mexerica_tool_plugin_destinations
        "plugin_local_finish" -> R.string.mexerica_tool_plugin_local_finish
        "plugin_project_overview" -> R.string.mexerica_tool_plugin_project_overview
        "plugin_project_thread" -> R.string.mexerica_tool_plugin_project_thread
        "plugin_propose" -> R.string.mexerica_tool_plugin_propose
        "plugin_result" -> R.string.mexerica_tool_plugin_result
        "plugin_status" -> R.string.mexerica_tool_plugin_status
        "port_forward_list" -> R.string.mexerica_tool_port_forward_list
        "port_forward_start" -> R.string.mexerica_tool_port_forward_start
        "port_forward_stop" -> R.string.mexerica_tool_port_forward_stop
        "project_deliverables" -> R.string.mexerica_tool_project_deliverables
        "project_wiki_search" -> R.string.mexerica_tool_project_wiki_search
        "read_automation_agenda" -> R.string.mexerica_tool_read_automation_agenda
        "render_artifact" -> R.string.mexerica_tool_render_artifact
        "render_chart" -> R.string.mexerica_tool_render_chart
        "report_task" -> R.string.mexerica_tool_report_task
        "request_user_decision" -> R.string.mexerica_tool_request_user_decision
        "research_read_page" -> R.string.mexerica_tool_research_read_page
        "research_search" -> R.string.mexerica_tool_research_search
        "routine_connection" -> R.string.mexerica_tool_routine_connection
        "save_memory" -> R.string.mexerica_tool_save_memory
        "send_bot_topic_note" -> R.string.mexerica_tool_send_bot_topic_note
        "send_message_to_thread" -> R.string.mexerica_tool_send_message_to_thread
        "send_sticker" -> R.string.mexerica_tool_send_sticker
        "set_thread_parent" -> R.string.mexerica_tool_set_thread_parent
        "skill_create" -> R.string.mexerica_tool_skill_create
        "skill_delete" -> R.string.mexerica_tool_skill_delete
        "skill_list" -> R.string.mexerica_tool_skill_list
        "skill_upsert" -> R.string.mexerica_tool_skill_upsert
        "skyberga_act" -> R.string.mexerica_tool_skyberga_act
        "skyberga_browser" -> R.string.mexerica_tool_skyberga_browser
        "skyberga_ink" -> R.string.mexerica_tool_skyberga_ink
        "skyberga_show" -> R.string.mexerica_tool_skyberga_show
        "skyberga_steps" -> R.string.mexerica_tool_skyberga_steps
        "slack_list_destinations" -> R.string.mexerica_tool_slack_list_destinations
        "slack_post" -> R.string.mexerica_tool_slack_post
        "social_search" -> R.string.mexerica_tool_social_search
        "stop_thread" -> R.string.mexerica_tool_stop_thread
        "team_directory" -> R.string.mexerica_tool_team_directory
        "todos" -> R.string.mexerica_tool_todos
        "unlink_session_resource" -> R.string.mexerica_tool_unlink_session_resource
        "update_box" -> R.string.mexerica_tool_update_box
        "update_session_checkpoint" -> R.string.mexerica_tool_update_session_checkpoint
        "update_task" -> R.string.mexerica_tool_update_task
        "update_thread" -> R.string.mexerica_tool_update_thread
        "update_user_decision" -> R.string.mexerica_tool_update_user_decision
        "use_pack" -> R.string.mexerica_tool_use_pack
        "use_saved_answer" -> R.string.mexerica_tool_use_saved_answer
        "voice_audio_guide" -> R.string.mexerica_tool_voice_audio_guide
        "voice_clean_audio" -> R.string.mexerica_tool_voice_clean_audio
        "voice_sound_effect" -> R.string.mexerica_tool_voice_sound_effect
        "voice_speech" -> R.string.mexerica_tool_voice_speech
        "web_fetch" -> R.string.mexerica_tool_web_fetch
        "web_search" -> R.string.mexerica_tool_web_search
        "whatsapp_contacts" -> R.string.mexerica_tool_whatsapp_contacts
        "whatsapp_messages" -> R.string.mexerica_tool_whatsapp_messages
        "whatsapp_reply" -> R.string.mexerica_tool_whatsapp_reply
        "wiki_read" -> R.string.mexerica_tool_wiki_read
        "wiki_search" -> R.string.mexerica_tool_wiki_search
        "withdraw_user_decision" -> R.string.mexerica_tool_withdraw_user_decision
        "workflow_list" -> R.string.mexerica_tool_workflow_list
        "workflow_save_draft" -> R.string.mexerica_tool_workflow_save_draft
        "workflow_stage_report" -> R.string.mexerica_tool_workflow_stage_report
        "workflow_start" -> R.string.mexerica_tool_workflow_start
        else -> null
    }

    @StringRes
    fun stepResource(title: String): Int? = if (title == "Naming this task") R.string.mx_step_naming_this_task else null

    fun parts(name: String): List<Pair<String, String?>> =
        name.removePrefix("select:").split(",").map { it.trim() to mcpTool.find(it.trim())?.groupValues?.get(1) }

    fun tools(name: String): List<String>? {
        val parts = parts(name)
        return if (parts.isEmpty() || parts.any { it.second == null }) null else parts.mapNotNull { it.second }
    }

    fun plain(tool: String): String {
        val words = tool.replace("nuphos", "", ignoreCase = true).replace(Regex("[_-]+"), " ").trim()
        return words.replaceFirstChar { it.uppercase() }
    }

    /** The calls behind [name]: each item of a `select:` list, or [name] itself. */
    fun items(name: String): List<String> =
        if (name.startsWith("select:")) name.removePrefix("select:").split(",").map { it.trim() }.filter { it.isNotEmpty() } else listOf(name)

    /**
     * The translated labels of the known tools behind [name] (`mcp__<server>__<tool>`, `<server>: <tool>` or a `select:`
     * list of them), one per item in order and without repeats; null when any item is not a tool known here.
     */
    fun knownResources(name: String): List<Int>? =
        tools(name)?.map { resource(it) ?: return null }?.distinct()

    fun isInternal(name: String): Boolean = internal.containsMatchIn(name)

    fun resources(name: String): List<Pair<Int?, String>>? =
        parts(name).takeIf { list -> list.any { it.second != null } }?.map { (raw, tool) ->
            if (tool != null) resource(tool) to plain(tool) else null to PluginsCopy.errorMessage(raw)
        }
}

@Composable
internal fun toolLabelText(raw: String): String {
    ToolLabels.stepResource(raw)?.let { return stringResource(it) }
    val tools = ToolLabels.resources(raw) ?: return PluginsCopy.errorMessage(raw)
    val labels = mutableListOf<String>()
    for ((id, fallback) in tools) labels += if (id != null) stringResource(id) else fallback
    return labels.joinToString(", ")
}

/** The error of a call: the tool's own text, or for our own tools its label and "failed". */
@Composable
internal fun toolErrorText(toolName: String, errorText: String, label: String): String =
    ChatSettingsContract.detailText(toolName, null, errorText, failed = true)?.let { stringResource(it) } ?: if (ToolLabels.isInternal(toolName)) stringResource(R.string.mx_tool_failed, label) else PluginsCopy.errorMessage(errorText)
