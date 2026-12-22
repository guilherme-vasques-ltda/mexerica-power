import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// A server that keeps one place per person and answers only when the test lets it.
@MainActor
private final class OnePlaceServer {
    var log: [String] = []
    private var held: String?
    private var asked = 0
    private var answers: [CheckedContinuation<Void, Never>] = []

    var waiting: Int { answers.count }

    func ask() async throws -> String? {
        asked += 1
        let id = "c\(asked)"
        check(held == nil, "asked for \(id) while \(held ?? "") was still held")
        held = id
        log.append("ask \(id)")
        await withCheckedContinuation { answers.append($0) }
        return id
    }

    func answer() { answers.removeFirst().resume() }

    func giveBack(_ id: String) async {
        await Task.yield()
        check(held == id, "gave back \(id) while holding \(held ?? "nothing")")
        held = nil
        log.append("back \(id)")
    }
}

@MainActor
private final class Call {
    var abandoned = false

    func claim(_ places: LiveCallPlaces, _ server: OnePlaceServer) -> Task<String?, Error> {
        Task {
            try await places.claim(abandoned: { self.abandoned }, ask: { try await server.ask() },
                                   giveBack: { await server.giveBack($0) })
        }
    }
}

@MainActor
private func until(_ condition: () -> Bool) async {
    for _ in 0..<1000 where !condition() { await Task.yield() }
    check(condition(), "timed out")
}

@main
@MainActor
enum LiveCallPlacesTests {
    static func main() async throws {
        do { // Kept: the call takes its place.
            let places = LiveCallPlaces(), server = OnePlaceServer()
            let kept = Call().claim(places, server)
            await until { server.waiting == 1 }
            server.answer()
            let id = try await kept.value
            check(id == "c1" && server.log == ["ask c1"], "a call that stays keeps its place: \(server.log)")
        }
        do { // Hung up while asking, the caller's task cancelled: given back, then the next one asks.
            let places = LiveCallPlaces(), server = OnePlaceServer()
            let call = Call(), first = call.claim(places, server)
            await until { server.waiting == 1 }
            call.abandoned = true
            first.cancel()
            let second = Call().claim(places, server)
            for _ in 0..<50 { await Task.yield() }
            check(server.log == ["ask c1"], "the next call waits for the abandoned one: \(server.log)")
            server.answer()
            await until { server.waiting == 1 }
            server.answer()
            let dropped = try await first.value, next = try await second.value
            check(dropped == nil && next == "c2", "the next call gets a place")
            check(server.log == ["ask c1", "back c1", "ask c2"], "given back before the next ask: \(server.log)")
        }
        do { // Hung up while waiting for the one before: no place is asked for.
            let places = LiveCallPlaces(), server = OnePlaceServer()
            let first = Call().claim(places, server)
            await until { server.waiting == 1 }
            let call = Call(), second = call.claim(places, server)
            call.abandoned = true
            server.answer()
            let kept = try await first.value, none = try await second.value
            check(kept == "c1" && none == nil && server.log == ["ask c1"], "nothing asked for a call already over: \(server.log)")
        }
        do { // Handed out and then not used: given back before the next one asks.
            let places = LiveCallPlaces(), server = OnePlaceServer()
            let first = Call().claim(places, server)
            await until { server.waiting == 1 }
            server.answer()
            let id = try await first.value
            places.release(id ?? "") { await server.giveBack($0) }
            let second = Call().claim(places, server)
            await until { server.waiting == 1 }
            server.answer()
            _ = try await second.value
            check(server.log == ["ask c1", "back c1", "ask c2"], "released before the next ask: \(server.log)")
        }
        do { // A refusal reaches the caller and never holds back the next call.
            struct Refused: Error {}
            let places = LiveCallPlaces(), server = OnePlaceServer()
            let refused = try? await places.claim(abandoned: { false }, ask: { throw Refused() }, giveBack: { _ in })
            check(refused == nil, "the refusal is thrown")
            let next = Call().claim(places, server)
            await until { server.waiting == 1 }
            server.answer()
            let id = try await next.value
            check(id == "c1", "the next call asks")
        }
        print("Live call places passed")
    }
}
