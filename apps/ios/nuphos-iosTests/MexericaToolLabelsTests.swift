import Foundation
import Testing
@testable import nuphos_ios

@Suite struct MexericaToolLabelsTests {
    @Test func anInternalToolLosesItsServerPrefix() {
        #expect(MexericaToolLabels.tools("select:mcp__nuphos-tools__rename_conversation") == ["rename_conversation"])
        #expect(MexericaToolLabels.tools("select:mcp__x__a,mcp__y__b") == ["a", "b"])
    }

    @Test func aServerTitleLosesItsServerName() {
        #expect(MexericaToolLabels.tools("nuphos-credentials: list_credentials") == ["list_credentials"])
        #expect(MexericaToolLabels.isInternal("select:mcp__nuphos-tools__rename_conversation"))
        #expect(!MexericaToolLabels.isInternal("mcp__github__create_issue"))
    }

    @Test func aNameThatIsNotAnInternalToolIsLeftAlone() {
        #expect(MexericaToolLabels.tools("bash") == nil)
        #expect(MexericaToolLabels.text("select:Read,mcp__nuphos-tools__rename_conversation") == "Read, Rename conversation")
        #expect(MexericaToolLabels.text("select:something") == "select:something")
        #expect(MexericaToolLabels.text("select:mcp__nuphos-tools__transcribe_media,mcp__nuphos-tools__translate_text") == "Transcribe audio or video, Translate text")
    }

    @Test func renderUiIsShownByItsLabel() {
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__render_ui") == "Show a visual block")
    }

    @Test func anUnknownToolIsShownWithoutTheProductWord() {
        #expect(MexericaToolLabels.plain("nuphos_do_thing") == "Do thing")
    }

    @Test func nativeLinearToolsAreShownByTheirLabels() {
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_accounts") == "See Linear accounts")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_search_issues") == "Search Linear issues")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_get_issue") == "Read a Linear issue")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_list_projects") == "List Linear projects")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_create_issue") == "Create a Linear issue")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_create_label") == "Create a Linear label")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_project_update") == "Post a Linear project update")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__method_propose") == "Suggest a way of working")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_comment") == "Comment on a Linear issue")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_update_issue") == "Change a Linear issue")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_set_status") == "Change Linear issue status")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_set_labels") == "Change Linear issue labels")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_set_cycle_project") == "Move Linear issue")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_link_pr") == "Link a pull request to Linear")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_relate_issues") == "Relate Linear issues")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__linear_link_conversation") == "Link Linear issue to conversation")
    }

    @Test func todoistToolsAreShownByTheirLabels() {
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_projects") == "See Todoist projects")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_sections") == "See Todoist sections")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_tasks") == "Read Todoist tasks")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_task") == "Read a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_completed") == "See completed Todoist tasks")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_create_task") == "Create a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_edit_task") == "Change a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_complete_task") == "Complete a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_reopen_task") == "Reopen a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_move_task") == "Move a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__todoist_delete_task") == "Delete a Todoist task")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__confluence_confirm") == "Confirm an action in Confluence")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__treg_call") == "Use a paid Treg tool")
        #expect(MexericaToolLabels.text("mcp__nuphos-tools__treg_answer") == "Get a Treg result")
    }
}
