import Foundation

private func check(_ condition: Bool, _ message: String) {
    if !condition { print("FAIL: \(message)"); exit(1) }
}

/// What the server and the file store answer, and what they were asked.
private final class Hub {
    var offered = true
    var online = true
    var now = Date(timeIntervalSince1970: 1_800_000_000)
    var bodies: [JSONValue] = []
    /// The answers to come, one per post; after them the server takes every message.
    var answers: [DeliveryFailure?] = []
    var delivered: [String] = []
    var pauses: [TimeInterval] = []
    var uploads = 0
    var beforePost: (() -> Void)?

    var ids: [String] { bodies.compactMap { $0["messages"]?[0]?["id"]?.stringValue } }

    func sender(_ outbox: OfflineOutbox) -> OfflineSender {
        let sender = OfflineSender(outbox: outbox, ports: .init(
            available: { self.offered },
            upload: { _, _ in self.uploads += 1; return .object(["type": .string("data-attachment")]) },
            post: { _, body in
                self.beforePost?()
                self.bodies.append(body)
                if !self.answers.isEmpty, let failure = self.answers.removeFirst() { throw failure }
            },
            online: { self.online },
            delivered: { self.delivered.append($0.id) },
            now: { self.now },
            sleep: { self.pauses.append($0); await Task.yield() }))
        sender.team = "team"
        return sender
    }
}

/// A file store that keeps parts by group and item, and the transfers API in front of it.
private final class Store {
    static let part = 8
    var size = 0
    var groups: [String: [Int: Data]] = [:]
    var opened = 0
    var expired: Set<String> = []
    var puts: [Int] = []
    var paths: [String] = []
    /// Fails the put of this number once.
    var drops: [Int: DeliveryFailure] = [:]
    var refuses: [Int: Int] = [:]
    var disabled = false

    func uploader() -> ResumableUpload {
        ResumableUpload(call: { path, body in
            self.paths.append(path)
            if path.isEmpty {
                self.opened += 1
                self.groups["g\(self.opened)"] = [:]
                return Data(#"{"groupId":"g\#(self.opened)","files":[{"id":"i1","relPath":"1-video.mp4","uploadUrl":"https://store.test/whole"}]}"#.utf8)
            }
            let group = String(path.split(separator: "/")[0])
            if self.disabled { throw DeliveryFailure(status: 404, code: "resumable_upload_disabled") }
            if self.expired.contains(group) { throw DeliveryFailure(status: 410, code: "transfer_expired") }
            let numbers = Array(1...((self.size + Self.part - 1) / Self.part))
            if path.hasSuffix("/finalize") {
                return Data(#"{"status":"\#(self.groups[group]!.count == numbers.count ? "ready" : "failed")"}"#.utf8)
            }
            let parts = numbers.map { number in
                let offset = (number - 1) * Self.part
                let link = self.groups[group]![number] == nil ? #","uploadUrl":"https://store.test/\#(group)/\#(number)""# : ""
                return #"{"number":\#(number),"offset":\#(offset),"size":\#(min(Self.part, self.size - offset))\#(link)}"#
            }
            return Data(#"{"contentType":"video/mp4","parts":[\#(parts.joined(separator: ","))]}"#.utf8)
        }, put: { url, data, type, _ in
            check(type == "video/mp4", "the part goes with the file's type")
            let number = Int(url.lastPathComponent)!
            self.puts.append(number)
            if let failure = self.drops.removeValue(forKey: number) { throw failure }
            if let status = self.refuses.removeValue(forKey: number) { return status }
            self.groups[url.pathComponents[1]]![number] = data
            return 200
        })
    }
}

@main
enum MexericaOfflineSendTests {
    static let root = FileManager.default.temporaryDirectory.appending(path: "offline-send-\(UUID().uuidString)", directoryHint: .isDirectory)

    static func box(_ account: String? = "https://hub|ana") -> OfflineOutbox {
        let outbox = OfflineOutbox(root: root)
        outbox.open(account)
        return outbox
    }

    static func send(_ id: String, session: String = "chat", team: String = "team", at: Date = Date(timeIntervalSince1970: 1_800_000_000), first: Bool = false) -> KeptSend {
        KeptSend(id: id, teamId: team, sessionId: session, keptAt: at, text: "text \(id)",
                 request: .object(["id": .string(session), "teamId": .string(team), "messages": .array([
                    .object(["id": .string(id), "role": .string("user"), "parts": .array([.object(["type": .string("text"), "text": .string(id)])])]),
                 ])]),
                 creation: first ? ["permissionMode": .string("auto")] : nil, native: true)
    }

    static func keep(_ sender: OfflineSender, _ send: KeptSend, files: [(name: String, source: OfflineOutbox.Source)] = []) throws {
        try sender.keep(send, files: files)
        sender.release(send.id)
    }

    static func fresh() { try? FileManager.default.removeItem(at: root) }

    static func main() async throws {
        defer { fresh() }
        try await survivesRelaunch()
        try await returnsInOrder()
        try await sameIdUntilTaken()
        try await firstMessageCreatesOnce()
        try await serverWithout()
        try await refusals()
        try await tooOld()
        try await isolation()
        try await unclaimed()
        try await cancelling()
        try await liveCopies()
        try await limit()
        try await resumesParts()
        try await expiredGroup()
        try await refusedLinks()
        failures()
        print("MexericaOfflineSendTests passed")
    }

    static func survivesRelaunch() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let sender = hub.sender(box())
        try keep(sender, send("a"), files: [("Photo.jpg", .data(Data("photo".utf8)))])
        try keep(sender, send("b"))
        await sender.settled()
        check(hub.bodies.isEmpty, "nothing is sent without a network")

        // A copy the app was closed in the middle of making was never a message.
        let half = root.appending(path: "https%3A%2F%2Fhub%7Cana/half", directoryHint: .isDirectory)
        try FileManager.default.createDirectory(at: half, withIntermediateDirectories: true)

        let outbox = box()
        check(outbox.items.map(\.id) == ["a", "b"], "reopened as \(outbox.items.map(\.id))")
        check(!FileManager.default.fileExists(atPath: half.path), "a half copy stayed")
        let file = outbox.items[0].files[0]
        check(file.name == "Photo.jpg" && outbox.url(of: file, in: outbox.items[0])?.pathExtension == "jpg", "the copy keeps its name and type")
        check(try Data(contentsOf: outbox.url(of: file, in: outbox.items[0])!) == Data("photo".utf8), "the copy keeps its bytes")
        let again = Hub()
        let reopened = again.sender(outbox)
        reopened.kick()
        await reopened.settled()
        check(again.ids == ["a", "b"] && again.uploads == 1, "a relaunch sends what was kept")
        check(again.bodies[0]["messages"]?[0]?["parts"]?.arrayValue?.count == 2, "the files go with the message")
        check(box().items.isEmpty, "a taken message leaves the disk")
    }

    static func returnsInOrder() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let sender = hub.sender(box())
        for id in ["1", "2", "3"] { try keep(sender, send(id)) }
        try keep(sender, send("other", session: "second"))
        check(sender.waits(in: "chat"), "a new message goes behind these")
        hub.online = true
        sender.kick()
        await sender.settled()
        check(hub.ids.filter { $0 != "other" } == ["1", "2", "3"], "sent as \(hub.ids)")
        check(Set(hub.delivered) == ["1", "2", "3", "other"] && !sender.waits(in: "chat"), "every conversation went")
    }

    static func sameIdUntilTaken() async throws {
        fresh()
        let hub = Hub()
        hub.answers = [.lost, DeliveryFailure(status: 409, code: "send_in_progress"), DeliveryFailure(status: 503), DeliveryFailure(status: 429), nil]
        let sender = hub.sender(box())
        var states: [KeptSend.State?] = []
        hub.beforePost = { states.append(box().items.first?.state) }
        try keep(sender, send("a"))
        await sender.settled()
        check(hub.ids == Array(repeating: "a", count: 5), "resent as \(hub.ids)")
        check(Set(hub.bodies).count == 1, "every try sends the same body")
        check(hub.bodies[0]["sendOnce"] == .bool(true) && hub.bodies[0]["streamId"] == .string("a-turn"), "sent once, on its own stream, whose id is not the message's")
        check(states.allSatisfy { $0 == .unconfirmed }, "written as unconfirmed before it goes")
        check(hub.pauses == [2, 4, 8, 16], "waited \(hub.pauses)")
        check(sender.outbox.items.isEmpty && hub.delivered == ["a"], "a 202 takes it off the queue")

        // Never left the device: still only waiting, and the wait stops growing at a minute.
        hub.pauses = []
        hub.answers = Array(repeating: DeliveryFailure(status: 0, neverLeft: true), count: 7) + [nil]
        var after: [KeptSend.State?] = []
        hub.beforePost = nil
        let waiting = hub.sender(box())
        let watched = Task { while !waiting.outbox.items.isEmpty { after.append(waiting.outbox.items.first?.state); await Task.yield() } }
        try keep(waiting, send("b"))
        await waiting.settled()
        await watched.value
        check(hub.pauses.max() == 60, "waited \(hub.pauses)")
        check(after.contains(.offline), "a request that never left does not read as unconfirmed")
    }

    static func firstMessageCreatesOnce() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let sender = hub.sender(box())
        try keep(sender, send("a", session: "new", first: true))
        try keep(sender, send("b", session: "new", first: true))
        check(sender.shown(team: "team", session: nil).map(\.id) == ["a", "b"], "the new chat composer shows them")
        check(sender.shown(team: "team", session: "chat").isEmpty, "another conversation does not")
        // Cancelled first: the next one starts the conversation.
        sender.cancel("a")
        try keep(sender, send("c", session: "new", first: true))
        hub.online = true
        sender.kick()
        await sender.settled()
        check(hub.ids == ["b", "c"], "sent as \(hub.ids)")
        check(hub.bodies[0]["permissionMode"] == .string("auto") && hub.bodies[1]["permissionMode"] == nil, "only the first one creates")
    }

    static func serverWithout() async throws {
        fresh()
        let hub = Hub()
        hub.offered = false
        let sender = hub.sender(box())
        try keep(sender, send("a"), files: [("a.txt", .data(Data("a".utf8)))])
        await sender.settled()
        check(hub.bodies.isEmpty && hub.uploads == 0, "a server without it never gets sendOnce nor files")
        check(sender.needsPerson(sender.outbox.items[0]), "it reads as not sent")
        hub.offered = true
        hub.answers = [DeliveryFailure(status: 409, code: "send_once_unavailable")]
        sender.kick()
        await sender.settled()
        check(hub.ids == ["a"] && !sender.available && sender.outbox["a"]?.state != .failed, "switched off meanwhile: kept, not retried")
        sender.cancel("a")
        check(box().items.isEmpty, "Cancel still works")

        let store = Store()
        store.size = 20
        store.disabled = true
        do { _ = try await upload(store); check(false, "a server without parts takes none") }
        catch let failure as DeliveryFailure { check(failure.unavailable && store.puts.isEmpty, "says so") }
    }

    static func refusals() async throws {
        fresh()
        let hub = Hub()
        hub.answers = [DeliveryFailure(status: 401)]
        let sender = hub.sender(box())
        try keep(sender, send("a"))
        await sender.settled()
        check(hub.ids == ["a"] && !sender.needsPerson(sender.outbox.items[0]), "a 401 waits for the sign-in")
        hub.answers = [DeliveryFailure(status: 403), .lost]
        try keep(sender, send("b"))
        try keep(sender, send("c"))
        await sender.settled()
        check(hub.ids == ["a", "a", "b", "b", "c"], "a refusal does not hold the next ones, which keep their order: \(hub.ids)")
        check(sender.shown(team: "team", session: "chat").map(\.id) == ["a"] && sender.outbox["a"]?.state == .failed, "the refused one stays")
        check(!sender.waits(in: "chat"), "a new message does not wait behind it")
        sender.kick()
        await sender.settled()
        check(hub.ids.count == 5, "a refused message does not go by itself")
        sender.tryNow("a")
        await sender.settled()
        check(hub.ids.last == "a" && hub.ids.count == 6 && sender.outbox.items.isEmpty, "Try now sends it")
    }

    static func tooOld() async throws {
        fresh()
        let hub = Hub()
        let sender = hub.sender(box())
        hub.online = false
        try keep(sender, send("a"))
        hub.now += 24 * 60 * 60 + 1
        try keep(sender, send("b", at: hub.now))
        try keep(sender, send("c", at: hub.now))
        hub.online = true
        check(sender.needsPerson(sender.outbox.items[0]), "a day later it reads as not sent")
        sender.kick()
        await sender.settled()
        check(hub.ids == ["b", "c"], "a day later it does not go by itself, nor hold the ones behind it: \(hub.ids)")
        check(sender.outbox.items.map(\.id) == ["a"], "it stays for its person")
        sender.tryNow("a")
        await sender.settled()
        check(hub.ids == ["b", "c", "a"], "its person sends it")
    }

    static func isolation() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let outbox = box()
        let sender = hub.sender(outbox)
        try keep(sender, send("a"), files: [("a.txt", .data(Data("a".utf8)))])
        try keep(sender, send("b", session: "elsewhere", team: "second"))
        hub.online = true
        sender.team = "third"
        sender.kick()
        await sender.settled()
        check(hub.bodies.isEmpty && sender.shown(team: "third", session: "chat").isEmpty, "another team neither sends nor shows it")
        sender.team = "second"
        sender.kick()
        await sender.settled()
        check(hub.ids == ["b"], "its own team sends it")

        // Another account, then nobody, then the first again.
        sender.halt()
        outbox.open("https://hub|bia")
        sender.team = "team"
        sender.kick()
        await sender.settled()
        check(outbox.items.isEmpty && hub.ids == ["b"], "another account neither sends nor shows it")
        check(box("https://other|ana").items.isEmpty, "nor does the same person on another server")
        outbox.open(nil)
        check(outbox.items.isEmpty, "signed out shows nothing")
        check(box().items.map(\.id) == ["a"], "switching accounts loses nothing")

        OfflineOutbox.erase("https://hub|ana", root: root)
        let left = FileManager.default.enumerator(atPath: root.path)?.allObjects.compactMap { $0 as? String } ?? []
        check(box().items.isEmpty && !left.contains { $0.contains("ana") }, "signing out erases messages and copies: \(left)")
    }

    static func unclaimed() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let sender = hub.sender(box())
        try keep(sender, send("a"), files: [("a.txt", .data(Data("a".utf8)))])
        let day: TimeInterval = 24 * 60 * 60
        func launch(_ days: Double, signedIn: [String] = []) {
            OfflineOutbox.eraseUnclaimed(signedIn: signedIn, now: hub.now.addingTimeInterval(days * day), root: root)
        }
        func waits() -> Bool { FileManager.default.enumerator(atPath: root.path)?.contains { "\($0)".hasSuffix("message.json") } == true }

        launch(0)
        launch(29)
        check(waits(), "a refused session keeps its messages for the next sign-in")
        launch(29.5, signedIn: ["https://hub|ana"])
        launch(31)
        launch(60)
        check(waits(), "signing in again starts the time over")
        check(box().items.map(\.id) == ["a"], "and the message is still there to send")
        launch(61)
        launch(90)
        check(waits(), "opening the account starts it over too")
        launch(91)
        check(!waits() && box().items.isEmpty, "after 30 days with nobody signed in they go")
    }

    static func cancelling() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let sender = hub.sender(box())
        try keep(sender, send("a"), files: [("a.txt", .data(Data("a".utf8)))])
        let copy = sender.outbox.url(of: sender.outbox.items[0].files[0], in: sender.outbox.items[0])!
        check(FileManager.default.fileExists(atPath: copy.path), "the file was copied")
        sender.cancel("a")
        check(!FileManager.default.fileExists(atPath: copy.path) && box().items.isEmpty, "Cancel erases the message and its copies")

        // Cancelled while its files go: it is not posted, and the next one goes.
        var cancelled: OfflineSender!
        let slow = OfflineSender(outbox: box(), ports: .init(
            available: { true },
            upload: { _, _ in cancelled.cancel("b"); try Task.checkCancellation(); return .null },
            post: { _, body in hub.bodies.append(body) },
            online: { true }, now: { hub.now }))
        slow.team = "team"
        cancelled = slow
        try slow.keep(send("b"), files: [("b.txt", .data(Data("b".utf8)))])
        try slow.keep(send("c"), files: [])
        slow.release("b")
        slow.release("c")
        await slow.settled()
        check(hub.ids == ["c"] && box().items.isEmpty, "sent \(hub.ids)")
    }

    static func liveCopies() async throws {
        fresh()
        let hub = Hub()
        let sender = hub.sender(box())
        try sender.keep(send("a"), files: [])
        sender.kick()
        await sender.settled()
        check(hub.bodies.isEmpty && sender.shown(team: "team", session: "chat").isEmpty, "a message the chat is sending is not sent twice")
        check(box().items.map(\.id) == ["a"], "but it is on disk already")
        sender.accepted("a")
        check(box().items.isEmpty, "the server took it")
        try sender.keep(send("b"), files: [])
        sender.release("b", state: .unconfirmed)
        await sender.settled()
        check(hub.ids == ["b"], "a dropped send goes again under its id")
        try sender.keep(send("c"), files: [])
        sender.discard("c")
        sender.discard("missing")
        check(box().items.isEmpty, "a refused send goes back to the chat")
    }

    static func limit() async throws {
        fresh()
        let hub = Hub()
        hub.online = false
        let sender = hub.sender(box())
        for index in 0..<OfflineOutbox.limit { try keep(sender, send("m\(index)")) }
        do { try keep(sender, send("extra")); check(false, "a conversation keeps only twenty") } catch is OfflineOutbox.Full {}
        try keep(sender, send("m0"))
        check(sender.outbox.items.count == 20, "the same message kept twice is one")
        try keep(sender, send("fits", session: "second"))
    }

    // MARK: - Files in parts

    private static let video = Data((0..<20).map { UInt8($0) })

    private static func upload(_ store: Store, from saved: KeptSend.Transfer? = nil, progress: Progress = Progress(totalUnitCount: 0),
                               save: @escaping (KeptSend.Transfer?) -> Bool = { _ in true }) async throws -> String {
        store.size = video.count
        let source = root.appending(path: "video.mp4")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try video.write(to: source)
        return try await store.uploader().run(
            [.init(name: "video.mp4", relPath: "1-video.mp4", size: video.count, type: "video/mp4") { try ResumableUpload.read(source, $0, $1) }],
            from: saved, progress: progress, save: save)
    }

    static func resumesParts() async throws {
        fresh()
        let store = Store()
        store.drops = [2: .lost]
        var saved: KeptSend.Transfer?
        let progress = Progress(totalUnitCount: 0)
        do {
            _ = try await upload(store, progress: progress) { saved = $0; check(store.puts.isEmpty, "the group is written before any byte"); return true }
            check(false, "a dropped connection stops the upload")
        } catch let failure as DeliveryFailure { check(failure.passing, "to try later") }
        check(store.puts == [1, 2] && saved?.groupId == "g1" && progress.completedUnitCount == 8, "stopped at \(store.puts)")
        store.puts = []
        let group = try await upload(store, from: saved, progress: progress)
        check(group == "g1" && store.opened == 1 && store.puts == [2, 3], "resumed with \(store.puts)")
        check(store.groups["g1"]!.sorted { $0.key < $1.key }.reduce(Data()) { $0 + $1.value } == video, "the file arrived whole")
        check(progress.completedUnitCount == 20 && progress.totalUnitCount == 20, "the share is the real one")
        store.puts = []
        _ = try await upload(store, from: saved)
        check(store.puts.isEmpty, "nothing goes again once the server has it")
    }

    static func expiredGroup() async throws {
        fresh()
        let store = Store()
        store.groups["g0"] = [1: Data()]
        store.expired = ["g0"]
        var saves: [String?] = []
        let group = try await upload(store, from: .init(groupId: "g0", items: ["1-video.mp4": "i1"])) { saves.append($0?.groupId); return true }
        check(group == "g1" && store.puts == [1, 2, 3], "an expired group starts over: \(store.puts)")
        check(saves == [nil, "g1"], "the old group is forgotten first: \(saves)")
        do { _ = try await upload(store, save: { _ in false }); check(false, "a cancelled message opens no upload") } catch is CancellationError {}
    }

    static func refusedLinks() async throws {
        fresh()
        let store = Store()
        store.refuses = [2: 403]
        _ = try await upload(store)
        check(store.puts == [1, 2, 2, 3], "an expired link asks again and goes on: \(store.puts)")
        check(store.paths.filter { $0.hasSuffix("/parts") }.count == 2, "with new links")
    }

    static func failures() {
        check(DeliveryFailure(URLError(.notConnectedToInternet)).neverLeft && !DeliveryFailure(URLError(.notConnectedToInternet)).mayHaveArrived, "offline never left")
        check(DeliveryFailure(URLError(.networkConnectionLost)).mayHaveArrived && DeliveryFailure(URLError(.timedOut)).passing, "a lost answer may have arrived")
        check(!DeliveryFailure(CocoaError(.fileReadNoSuchFile)).passing, "a missing copy needs its person")
        check(!DeliveryFailure(status: 409).passing && !DeliveryFailure(status: 422).passing, "other refusals need their person")
        check(DeliveryFailure(status: 403, code: "legal_consent_required").passing && !DeliveryFailure(status: 403).passing, "new Terms hold the message until they are accepted")
    }
}
