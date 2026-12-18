// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import Foundation
import Testing
@testable import nuphos_ios

enum AppLinkTests {
    @Test static func run() {
        let team = "69e989027ab63e8d6a0ffcb6"
        let child = "6797aa32-c875-42d7-8530-1c635060bae5"
        func route(_ link: String) -> AppLink? { AppLink(URL(string: link)!) }
        func handoff(_ page: String) -> String {
            var components = URLComponents(string: "mexerica://open")!
            components.queryItems = [.init(name: "url", value: page), .init(name: "path", value: URL(string: page)?.path())]
            return components.url!.absoluteString
        }

        let session = "https://web.mexerica.app/teams/\(team)/agent/\(child)"
        let plan = "https://web.mexerica.app/teams/\(team)/plans/42"

        // A tapped nuphos.ai link and the page nuphos.ai hands over through
        // "Open in Nuphos" land on the same screen.
        for link in [session, handoff(session)] {
            #expect(route(link) == .session(teamId: team, sessionId: child), Comment(rawValue: link))
        }
        for link in [plan, handoff(plan)] {
            #expect(route(link) == .plan(PlanLink.Target(teamId: team, planId: "42")), Comment(rawValue: link))
        }
        #expect(route("/teams/\(team)/agent/\(child)") == .session(teamId: team, sessionId: child))
        // The Live Activity's own link outside its rows opens the conversation list.
        #expect(route(SessionLink.conversations.absoluteString) == .conversations)

        // Pages without an app screen keep the app where it is.
        for page in [
            "https://web.mexerica.app/teams/\(team)/devices/6654656b-87b7-c9a0-7f3a-5d7817b8b06e",
            "https://web.mexerica.app/teams/\(team)/agent/memories",
            "https://web.mexerica.app/teams/\(team)/infra/aws/793407052998",
            "https://web.mexerica.app/",
        ] {
            #expect(route(page) == nil, Comment(rawValue: page))
            #expect(route(handoff(page)) == nil, Comment(rawValue: handoff(page)))
        }

        // Plan links accept only plain ids and refuse dot segments or encoded slashes.
        for page in [
            "https://web.mexerica.app/teams/\(team)/plans/%2e%2e",
            "https://web.mexerica.app/teams/\(team)/plans/%2E%2E%2Fother",
            "https://web.mexerica.app/teams/\(team)/plans/..%5Cother",
            "https://web.mexerica.app/teams/\(team)/plans/a%2Fb",
            "https://web.mexerica.app/teams/..%5Cother/plans/plan-1",
            "https://web.mexerica.app/teams/\(team)/plans/plan-1/extra",
            "https://web.mexerica.app/teams/\(team)/plans/a b",
            "https://web.mexerica.app/teams/\(team)/plans/\(String(repeating: "a", count: 129))",
        ] {
            #expect(route(page) == nil, Comment(rawValue: page))
            #expect(route(handoff(page)) == nil, Comment(rawValue: handoff(page)))
        }
        #expect(route("https://web.mexerica.app/teams/team-1/plans/plan_1-a") == .plan(PlanLink.Target(teamId: "team-1", planId: "plan_1-a")))

        // The hand-off carries no more trust than the page inside it.
        for link in [
            handoff("https://evil.com/teams/\(team)/agent/\(child)"),
            handoff("https://dev.mexerica.app/teams/\(team)/agent/\(child)"),
            handoff("http://web.mexerica.app/teams/\(team)/agent/\(child)"),
            handoff(handoff(session)),
            "mexerica://open?path=/teams/\(team)/agent/\(child)",
            "mexerica://agent-chat?url=\(session)",
            "mexerica://open",
        ] {
            #expect(route(link) == nil, Comment(rawValue: link))
        }
        print("App link passed")
    }
}
