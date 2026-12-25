import Foundation
import Testing
@testable import nuphos_ios

/// Changing the team drops what Berga showed of the one before, whatever page is open.
struct HomeTeamChangeTests {
    private final class Backend: URLProtocol, @unchecked Sendable {
        override class func canInit(with request: URLRequest) -> Bool { request.url?.absoluteString.contains("team-change-") == true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            guard let url = request.url else { return }
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: nil)!,
                                cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data("{}".utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
        override func stopLoading() {}
    }

    private struct Source: BergaSource {
        func checkSupport() async throws -> Bool { true }
        func waiting(cursor: String?) async throws -> BergaWaiting {
            BergaWaiting(proposals: [BergaProposal(id: "p1", name: "Stock", role: "", handoff: true, originSessionId: nil)])
        }
        func openChat(locale: String) async throws -> String { "berga-chat" }
        func answer(_ proposalId: String, accept: Bool) async throws {}
        func change(_ request: BergaRequest, action: BergaAction) async throws -> Bool { true }
    }

    @Test @MainActor func aTeamChangeDropsTheProposalsOfTheOneBefore() async {
        URLProtocol.registerClass(Backend.self)
        defer { URLProtocol.unregisterClass(Backend.self) }
        let home = MexericaHome()
        home.berga.use(Source(), scope: "team-change-a")
        await home.berga.refresh()
        #expect(home.berga.waiting.proposals.count == 1)
        await home.refresh(token: "test", teamId: "team-change-b")
        #expect(home.berga.waiting.proposals.isEmpty)
        #expect(!home.berga.enabled)
    }
}
