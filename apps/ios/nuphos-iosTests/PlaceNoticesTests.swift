import Foundation
import Testing
@testable import nuphos_ios

/// From a border crossed to what the server hears of it (MEP-1912).
struct PlaceNoticesTests {
    private final class Server: URLProtocol, @unchecked Sendable {
        nonisolated(unsafe) static var heard: [(path: String, body: Data)] = []

        override class func canInit(with request: URLRequest) -> Bool { request.url?.path.contains("place-notice-team") == true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            guard let url = request.url else { return }
            var body = request.httpBody ?? Data()
            if let stream = request.httpBodyStream {
                stream.open()
                var bytes = [UInt8](repeating: 0, count: 4096)
                while case let count = stream.read(&bytes, maxLength: bytes.count), count > 0 { body.append(contentsOf: bytes[..<count]) }
                stream.close()
            }
            Self.heard.append((url.path, body))
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: nil)!,
                                cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(#"{"started":true}"#.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }
        override func stopLoading() {}
    }

    @Test @MainActor func anArrivalIsToldOnceAndNeverSaysWhere() async throws {
        URLProtocol.registerClass(Server.self)
        defer { URLProtocol.unregisterClass(Server.self) }
        var book = PlaceBook()
        let saved = book.save(SavedPlace(id: "office", name: "Secret office", latitude: -23.5614, longitude: -46.6559))
        let used = book.use(PlaceAutomation(id: "auto-1", teamId: "place-notice-team", placeId: "office", event: .arrive))
        #expect(saved && used)
        book.settle("office", inside: false)
        let now = Date.now
        // iOS may report the same border more than once.
        let starts = book.crossed("office", arriving: true, at: now) + book.crossed("office", arriving: true, at: now.addingTimeInterval(5))
        #expect(starts.count == 1)
        let start = try #require(starts.first)

        // The app coming back on screen asks again while the first notice is on its way.
        async let first = PlaceNotices.shared.send(start, token: "test")
        async let second = PlaceNotices.shared.send(start, token: "test")
        let outcomes = await [first, second]
        #expect(outcomes.compactMap { $0 } == [.started])

        #expect(Server.heard.count == 1)
        let heard = try #require(Server.heard.first)
        #expect(heard.path.hasSuffix("/teams/place-notice-team/mexerica-home/place-automations/auto-1/crossings"))
        let body = try #require(JSONSerialization.jsonObject(with: heard.body) as? [String: String])
        #expect(body == ["requestId": start.id, "event": "arrive"])
        book.settle(start.id, .started)
        #expect(book.waiting.isEmpty)
    }
}
