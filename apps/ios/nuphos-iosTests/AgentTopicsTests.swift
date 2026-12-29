import Foundation
import Testing
@testable import nuphos_ios

@MainActor
enum AgentTopicsTests {
    private static func list(_ body: String) -> [AgentTopic]? {
        AgentTopicsAPI.listed(Data(body.utf8), botId: "root")
    }

    @Test static func unavailableAndEmptyAreDifferent() {
        #expect(list(#"{"topics":[]}"#) == [])
        #expect(list(#"{"capabilities":["model"]}"#) == nil)
        #expect(list("<html>Unavailable</html>") == nil)
        #expect(list(#"{"topics":[{"sessionId":"root","title":""}]}"#) == nil)
        #expect(list(#"{"topics":[{"sessionId":"a","title":""},{"sessionId":"a","title":"Duplicate"}]}"#) == nil)
    }

    @Test static func blankTopicIsASeparateSession() {
        let blank = AgentTopicsAPI.topic(.object(["sessionId": .string("new"), "title": .string("")]), botId: "root")
        #expect(blank == AgentTopic(sessionId: "new", title: "", needsAnswer: false))
        #expect(blank?.id == "new")
        #expect(list(#"{"topics":[{"sessionId":" ","title":"No session"}]}"#) == nil)
        #expect(list(#"{"topics":[{"sessionId":"../root","title":""}]}"#) == nil)
    }

    @Test static func onlyPendingQuestionsForAPersonAreMarked() {
        let rows = list("""
        {"capabilities":["future"],"topics":[
          {"sessionId":"first","title":"Review","decisions":[{"id":"q1","category":"approval","question":"Continue?","revision":2}]},
          {"sessionId":"second","title":"Draft","decisions":[{"id":"q2","category":"unknown","question":"Continue?"}]},
          {"sessionId":"third","title":"Notes","decisions":[]}
        ]}
        """)
        #expect(rows?.map(\.id) == ["first", "second", "third"])
        #expect(rows?.map(\.needsAnswer) == [true, false, false])
    }
}
