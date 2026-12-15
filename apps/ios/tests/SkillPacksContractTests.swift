// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

private func data(_ json: String) -> Data { Data(json.utf8) }

private func encoded<T: Encodable>(_ value: T) -> [String: Any] {
    (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(value))) as? [String: Any] ?? [:]
}

private let commitA = String(repeating: "a", count: 40)
private let commitB = String(repeating: "b", count: 40)

@main
enum SkillPacksContractTests {
    static func main() {
        capabilities()
        oldServerPacks()
        currentServerPacks()
        previewAndInstall()
        updates()
        results()
        reads()
        print("Skill packs contract passed")
    }

    /// An older or switched-off server answers 404 (the app reads no body) or `{}`: nothing is shown.
    private static func capabilities() {
        check(SkillPacks.capabilities(data("{}")) == false, "an empty answer keeps packs off")
        check(SkillPacks.capabilities(data(#"{"error":{"code":"not_found","message":"Not found"}}"#)) == false, "a 404 body keeps packs off")
        check(SkillPacks.capabilities(data("not json")) == false, "an unreadable answer keeps packs off")
        check(SkillPacks.capabilities(data(#"{"skillPacks":true}"#)) == false, "only the announced version turns packs on")
        check(SkillPacks.capabilities(data(#"{"skillPacks":2}"#)) == false, "a version this app does not know keeps packs off")
        check(SkillPacks.capabilities(data(#"{"skillPacks":1}"#)), "skillPacks 1 turns packs on")
        check(SkillPacks.capabilities(data(#"{"skillPacks":1,"somethingNew":true}"#)), "unknown keys are ignored")
    }

    /// A server before `update` and `canRemove`: no update waiting, and Remove stays as the server decides on its own.
    private static func oldServerPacks() {
        let packs = SkillPacks.packs(data(#"""
        {"packs":[{"id":"p1","repo":"acme/skills","title":"Acme","publisher":"Acme","description":{"en":"English only"},
          "homepage":"https://example.test","license":"MIT","installed":[]}]}
        """#))
        check(packs.count == 1, "a pack without update and canRemove is read")
        check(packs[0].pendingUpdates == 0, "a missing update means nothing waiting")
        check(packs[0].canRemove, "a missing canRemove means Remove is offered")
        check(!SkillPacks.canManage(.team, canEditTeam: false), "a team viewer gets no actions, even when an older server leaves canRemove out")
        check(SkillPacks.canManage(.personal, canEditTeam: false) && SkillPacks.canManage(.team, canEditTeam: true),
              "personal packs and an editor's team packs can be acted on")
        check(packs[0].installedVersion == nil, "nothing installed has no version")
        check(packs[0].description(locale: "pt-BR") == "English only", "without pt-BR the English description is shown")
        check(SkillPacks.packs(data("{}")).isEmpty, "an answer without packs is an empty list")
        check(SkillPacks.packs(data(#"{"packs":[{"id":"p1"}]}"#)).isEmpty, "an entry this app cannot read is dropped")
    }

    private static func currentServerPacks() {
        let packs = SkillPacks.packs(data(#"""
        {"packs":[{"id":"p1","repo":"acme/skills","title":"Acme","publisher":"Acme","description":{"en":"Hello","pt-BR":"Olá"},
          "homepage":"https://example.test","license":"Apache-2.0",
          "installed":[{"name":"one","path":"skills/eng/one","commitSha":"\#(commitA)","installedAt":"2026-12-01T00:00:00Z"},
                       {"name":"two","path":"skills/eng/two","commitSha":"\#(commitB)","installedAt":"2026-12-02T00:00:00Z"}],
          "update":{"latestCommit":"\#(commitB)","names":["one"],"checkedAt":"2026-12-03T00:00:00Z"},"canRemove":false},
         {"id":"p2","repo":"acme/more","title":"More","publisher":"Acme","description":{"en":"x"},"license":"MIT","installed":[],"update":null}]}
        """#))
        check(packs.count == 2, "both packs are read")
        check(packs[0].pendingUpdates == 1, "update names are counted")
        check(!packs[0].canRemove, "canRemove false hides Remove")
        check(packs[0].installedVersion == "bbbbbbb", "the version is the newest install's short commit")
        check(packs[0].installed.count == 2, "installed skills are read")
        check(packs[0].description(locale: "pt-BR") == "Olá", "pt-BR is shown in Portuguese")
        check(packs[0].description(locale: "en") == "Hello", "English otherwise")
        check(packs[1].pendingUpdates == 0, "update null means nothing waiting")
    }

    private static func previewAndInstall() {
        let json = #"""
        {"id":"p1","repo":"acme/skills","title":"Acme","publisher":"Acme","description":{"en":"Hello"},"homepage":null,
         "commitSha":"\#(commitA)","reviewId":"r1","license":{"spdx":"MIT","file":"LICENSE","text":"…","matches":false},
         "skills":[{"name":"one","description":"First","path":"skills/eng/one","fileCount":2,"totalBytes":10,"skipped":[],"problem":null,"executables":["run.sh"]},
                   {"name":"bad","description":null,"path":"skills/eng/bad","fileCount":1,"totalBytes":1,"skipped":["x"],"problem":{"code":"too_large","message":"Too large"},"executables":[]},
                   {"name":"wip","description":"","path":"skills/in-progress/wip","fileCount":1,"totalBytes":1,"skipped":[],"problem":null,"executables":[]}],
         "truncated":true}
        """#
        guard let preview = SkillPacks.preview(data(json)) else { return check(false, "a preview is read") }
        check(preview.commitSha == commitA && preview.reviewId == "r1", "commit and review are read")
        check(!preview.licenseMatches && preview.licenseSpdx == "MIT", "a license that no longer matches is flagged")
        check(preview.licenseText == "…", "the source's license text is kept to show next to the warning")
        check(preview.truncated, "a truncated list is flagged")
        check(preview.skills[1].problem == "too_large", "a problem is read as the code of { code, message }, for the app to word")
        check(preview.skills[0].executables == ["run.sh"], "executables are read")
        check(preview.defaultSelection == ["one"], "skills with a problem or in progress are not picked by default")

        let request = SkillPacks.installRequest(preview, selected: ["one", "bad"])
        check(request == SkillPackInstallRequest(commitSha: commitA, names: ["one"], reviewId: "r1"), "the install names the review and skips problems")
        let body = encoded(request)
        check(body["commitSha"] as? String == commitA && body["reviewId"] as? String == "r1" && body["names"] as? [String] == ["one"],
              "the install body is { commitSha, names, reviewId }")
        check(SkillPacks.installRequest(preview, selected: ["bad"]) == nil, "nothing installable, nothing to send")
        let future = SkillPacks.preview(data(json.replacingOccurrences(of: "too_large", with: "unknown_problem")))!
        check(future.skills[1].problem == "unknown_problem", "a newer problem remains a refusal by code")
        check(SkillPacks.installRequest(future, selected: ["one", "bad"])?.names == ["one"],
              "an unknown refusal does not prevent installing a different skill")

        let old = SkillPacks.preview(data(json.replacingOccurrences(of: #""reviewId":"r1","#, with: "")))
        check(old?.reviewId == nil, "an older server sends no review")
        let bare = SkillPacks.preview(data(json.replacingOccurrences(of: #""text":"…","#, with: "")))
        check(bare?.licenseText == nil, "a server that sends no license text leaves it out")
        check(encoded(SkillPacks.installRequest(old!, selected: ["one"])!)["reviewId"] == nil, "without a review the body leaves it out")

        let many = (0..<60).map { #"{"name":"s\#($0)","path":"skills/eng/s\#($0)","problem":null}"# }.joined(separator: ",")
        let big = SkillPacks.preview(data(#"{"id":"p","repo":"r","title":"t","commitSha":"\#(commitA)","license":{"spdx":"MIT","matches":true},"skills":[\#(many)]}"#))
        check(big?.defaultSelection.count == SkillPacks.maxNames, "at most 50 are picked")
        check(SkillPacks.installRequest(big!, selected: Set(big!.skills.map(\.name)))?.names.count == SkillPacks.maxNames, "at most 50 are sent")
        check(SkillPacks.preview(data(#"{"id":"p"}"#)) == nil, "a preview without commit or license is not read")
        check(SkillPacks.reviewAgainCodes == ["skill_pack_unknown_commit", "skill_pack_review_required", "skill_not_installable"],
              "a stale review, or a chosen skill that can no longer be written, sends the person back to review")
        check(SkillPacks.busyCode == "skill_pack_busy" && !SkillPacks.reviewAgainCodes.contains(SkillPacks.busyCode),
              "a busy pack sends the person back to the list, not to review")
    }

    private static func updates() {
        let check1 = SkillPacks.updates(data(#"""
        {"reviewId":"u1","updates":[
          {"name":"one","path":"skills/eng/one","installedCommit":"\#(commitA)","latestCommit":"\#(commitB)","status":"update_available","edited":false,
           "changes":{"added":["new.md"],"changed":["SKILL.md"],"removed":[]},"problem":null,"executables":["new.sh"]},
          {"name":"edited","path":"skills/eng/edited","installedCommit":"\#(commitA)","latestCommit":"\#(commitB)","status":"update_available","edited":true,
           "changes":{"added":[],"changed":["SKILL.md"],"removed":["old.md"]},"problem":null,"executables":[]},
          {"name":"broken","path":"p","installedCommit":"\#(commitA)","latestCommit":"\#(commitB)","status":"update_available","edited":false,
           "changes":{"added":[],"changed":[],"removed":[]},"problem":{"code":"x","message":"Broken"},"executables":[]},
          {"name":"same","path":"p","installedCommit":"\#(commitA)","latestCommit":"\#(commitA)","status":"up_to_date","edited":false,
           "changes":{"added":[],"changed":[],"removed":[]},"problem":null,"executables":[]},
          {"name":"gone","path":"p","installedCommit":"\#(commitA)","latestCommit":null,"status":"source_missing","edited":false,
           "changes":{"added":[],"changed":[],"removed":[]},"problem":null,"executables":[]},
          {"name":"future","status":"something_new"}]}
        """#))
        check(check1.reviewId == "u1", "the update review is read")
        check(check1.updates.count == 5, "an unknown status is dropped")
        check(check1.updates[0].added == ["new.md"] && check1.updates[0].changed == ["SKILL.md"], "changes are read")
        check(check1.updates.filter(\.updatable).map(\.name) == ["one"], "only available updates without a problem or an edit are offered")

        let all = Set(check1.updates.map(\.name))
        guard let request = SkillPacks.updateRequest(check1, selected: all) else { return check(false, "an update is sent") }
        check(request.names == ["one"], "only updatable skills are sent")
        check(request.overwriteEdited == [], "an edited skill is never overwritten")
        check(request.commits == ["one": commitB], "each skill names the reviewed latest commit")
        check(request.reviewId == "u1", "the update names its review")
        let body = encoded(request)
        check(body["reviewId"] as? String == "u1" && (body["commits"] as? [String: String])?["one"] == commitB,
              "the update body is { names, overwriteEdited, commits, reviewId }")
        check(SkillPacks.updateRequest(check1, selected: ["same", "gone", "broken", "edited"]) == nil, "nothing updatable, nothing to send")
        let old = SkillPacks.updates(data(#"{"updates":[]}"#))
        check(old.reviewId == nil && old.updates.isEmpty, "an older server sends no review")

        check(!check1.allUpToDate, "an update held back by an edit, a problem or a missing source is not \"up to date\"")
        check(old.allUpToDate, "no installed skills is up to date")
        let blocked = SkillPacks.updates(data(#"{"updates":[{"name":"e","path":"p","installedCommit":"\#(commitA)","latestCommit":"\#(commitB)","status":"update_available","edited":true}]}"#))
        check(!blocked.allUpToDate && !blocked.updates.contains(where: \.updatable), "nothing to apply is still not \"up to date\" when an edit holds one back")

        let many = (0..<51).map {
            #"{"name":"s\#($0)","path":"p","installedCommit":"\#(commitA)","latestCommit":"\#(commitB)","status":"update_available","edited":false}"#
        }.joined(separator: ",")
        let big = SkillPacks.updates(data(#"{"updates":[\#(many)]}"#))
        var chosen = Set<String>()
        for update in big.updates { chosen = SkillPacks.toggled(chosen, update.name, on: true) }
        check(chosen.count == SkillPacks.maxNames && !chosen.contains("s50"), "the 51st update can't be switched on")
        check(SkillPacks.updateRequest(big, selected: chosen)?.names.count == SkillPacks.maxNames, "every update switched on is sent")
        chosen = SkillPacks.toggled(chosen, "s0", on: false)
        check(SkillPacks.toggled(chosen, "s50", on: true).contains("s50"), "after switching one off another can be switched on")
        check(SkillPacks.toggled(["a"], "a", on: true) == ["a"] && SkillPacks.toggled(["a"], "a", on: false).isEmpty, "a switch adds or removes one name")
    }

    private static func reads() {
        var reads = SkillPackReads()
        let team = reads.begin(.team)
        let personal = reads.begin(.personal)
        check(reads.isCurrent(personal, scope: .personal), "the newest read for the scope on screen lands")
        check(!reads.isCurrent(team, scope: .personal), "a read for the other scope that answers last is dropped")
        let first = reads.begin(.personal)
        let second = reads.begin(.personal)
        check(!reads.isCurrent(first, scope: .personal) && reads.isCurrent(second, scope: .personal), "an older read of the same scope is dropped")
        check(!reads.isCurrent(second, scope: .team), "a read lands only while its scope is on screen")
    }

    private static func results() {
        check(SkillPacks.names(data(#"{"installed":[{"name":"one"},{"name":"two"}]}"#), key: "installed") == ["one", "two"], "installed skills are counted")
        check(SkillPacks.names(data(#"{"removed":["one"]}"#), key: "removed") == ["one"], "removed names are counted")
        check(SkillPacks.names(data("{}"), key: "updated").isEmpty, "a missing list counts nothing")
    }
}
