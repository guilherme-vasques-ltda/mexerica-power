import Foundation
import Testing
@testable import nuphos_ios

enum ModerationAPITests {
    nonisolated private final class Backend: URLProtocol, @unchecked Sendable {
        override class func canInit(with request: URLRequest) -> Bool { true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

        override func startLoading() {
            guard let url = request.url else { return }
            let status: Int
            let json: String
            switch (url.host(), url.path(), request.httpMethod) {
            case ("old.example.test", _, _):
                status = 404; json = "{}"
            case (_, "/agent/mexerica-moderation/capabilities", "GET"):
                status = 200; json = #"{"reports": true, "pages": true, "blocks": true}"#
            case (_, "/agent/mexerica-moderation/direct/chat", "PUT"):
                status = 200; json = #"{"memberId": "peer", "blocked": true}"#
            case (_, "/agent/mexerica-moderation/reports", "POST"):
                status = 429; json = #"{"error":{"code":"moderation_rate_limit"}}"#
            default:
                status = 404; json = "{}"
            }
            let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: nil, headerFields: ["Content-Type": "application/json"])!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(json.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }

        override func stopLoading() {}
    }

    private static func api(host: String = "example.test") -> ModerationAPI {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [Backend.self]
        return ModerationAPI(token: "fixture", base: URL(string: "https://\(host)")!, session: URLSession(configuration: config))
    }

    @Test static func oldServerDoesNotOfferControls() async {
        let old = await api(host: "old.example.test").features()
        #expect(!old.reports && !old.pages && !old.blocks)
        let current = await api().features()
        #expect(current.reports && current.pages && current.blocks)
    }

    @Test static func directChatAndReportUseTheServerResponse() async throws {
        let service = api()
        #expect(try await service.direct("chat", teamId: "team", blocked: true) == DirectMemberBlock(memberId: "peer", blocked: true))
        do {
            try await service.report(.member("peer"), reason: "Review", teamId: "team")
            Issue.record("A refused report was treated as received")
        } catch let error as BotStorageAPI.Failed {
            #expect(error.status == 429)
        }
    }

    @Test static func linksDoNotIncludePrivateAccessParameters() {
        #expect(ModerationTarget.publicPageLink(" https://test-page.mexerica.page/ "))
        #expect(!ModerationTarget.publicPageLink("https://test-page.mexerica.page/?key=fixture"))
        #expect(!ModerationTarget.publicPageLink("https://test-page.mexerica.page.example.test/"))
        #expect(ModerationTarget.message(conversationId: "chat", messageId: "post").body == [
            "kind": "message", "conversationId": "chat", "messageId": "post",
        ])
    }
}
