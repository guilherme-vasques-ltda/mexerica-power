import Foundation
import Testing
@testable import nuphos_ios

@MainActor
struct MexericaPersonalAreasTests {
    private let opIdRegex = /^\d{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

    @Test func limitsCountTheSameUnitsAsTheServer() {
        #expect(MexericaNotesLimits.validate(title: String(repeating: "🍊", count: 101), body: "", category: "") == .titleTooLong(202))
        #expect(MexericaPeopleLimits.validateHistory(String(repeating: "a\u{301}", count: 201)) == .historyTooLong(402))
    }

    @Test func historyRetryUsesTheSameEntryAndOperation() throws {
        let draft = MexericaHistoryDraft(text: "  Confirmar horário  ")
        let encoder = JSONEncoder()
        encoder.outputFormatting = .sortedKeys
        func payload(_ draft: MexericaHistoryDraft) throws -> Data {
            let fields = MexericaPersonFields(name: "Exemplo", relation: "", notes: "", contact: nil,
                                              dates: [], routines: [], log: [draft.entry])
            return try encoder.encode(MexericaPeopleAPI.EditBody(id: "p1", opId: draft.opId, baseRev: 1, fields: fields))
        }
        #expect(draft.entry.text == "Confirmar horário")
        let first = try payload(draft)
        #expect(try payload(draft) == first)
        #expect(try payload(MexericaHistoryDraft(text: "Outro horário")) != first)
    }

    @Test func notesLimitsRejectOversizedInputWithoutTruncating() {
        #expect(MexericaNotesLimits.validate(title: "   ", body: "  ", category: "") == .empty)
        #expect(MexericaNotesLimits.validate(title: String(repeating: "a", count: 201), body: "ok", category: "") == .titleTooLong(201))
        #expect(MexericaNotesLimits.validate(title: "ok", body: "ok", category: String(repeating: "c", count: 41)) == .categoryTooLong(41))
        #expect(MexericaNotesLimits.validate(title: "ok", body: String(repeating: "b", count: 100_001), category: "") == .bodyTooLong(100_001))
        #expect(MexericaNotesLimits.validate(
            title: String(repeating: "a", count: 200),
            body: String(repeating: "b", count: 100_000),
            category: String(repeating: "c", count: 40)
        ) == nil)
    }

    @Test func peopleLimitsRejectOversizedInputWithoutTruncating() {
        #expect(MexericaPeopleLimits.validatePerson(name: " ", relation: "", contact: "", notes: "") == .emptyName)
        #expect(MexericaPeopleLimits.validatePerson(name: String(repeating: "a", count: 121), relation: "", contact: "", notes: "") == .nameTooLong(121))
        #expect(MexericaPeopleLimits.validatePerson(name: "Ana", relation: String(repeating: "r", count: 61), contact: "", notes: "") == .relationTooLong(61))
        #expect(MexericaPeopleLimits.validatePerson(name: "Ana", relation: "", contact: String(repeating: "c", count: 201), notes: "") == .contactTooLong(201))
        #expect(MexericaPeopleLimits.validatePerson(name: "Ana", relation: "", contact: "", notes: String(repeating: "n", count: 4001)) == .notesTooLong(4001))
        #expect(MexericaPeopleLimits.validatePerson(
            name: String(repeating: "a", count: 120),
            relation: String(repeating: "r", count: 60),
            contact: String(repeating: "c", count: 200),
            notes: String(repeating: "n", count: 4000)
        ) == nil)
        #expect(MexericaPeopleLimits.validateHistory("   ") == .emptyHistory)
        #expect(MexericaPeopleLimits.validateHistory(String(repeating: "h", count: 401)) == .historyTooLong(401))
        #expect(MexericaPeopleLimits.validateHistory(String(repeating: "h", count: 400)) == nil)
    }

    @Test func opIdsMatchBackendSchema() {
        #expect(MexericaNotesAPI.newOpId().wholeMatch(of: opIdRegex) != nil)
        #expect(MexericaPeopleAPI.newOpId().wholeMatch(of: opIdRegex) != nil)
    }

    @Test func personEditEmitsExplicitNullForYearAndLastDoneAndOmitsNilOptionals() throws {
        let body = MexericaPeopleAPI.EditBody(
            id: "11111111-1111-4111-8111-111111111111",
            opId: MexericaPeopleAPI.newOpId(),
            baseRev: 2,
            fields: MexericaPersonFields(
                name: "Ana",
                relation: "Cliente",
                notes: "Observação",
                contact: nil,
                dates: [MexericaPersonDate(id: "22222222-2222-4222-8222-222222222222", label: "Aniversário", month: 5, day: 14, year: nil)],
                routines: [MexericaPersonRoutine(id: "33333333-3333-4333-8333-333333333333", label: "Ligar", unit: "month", every: 1, start: "2026-01-01", lastDone: nil, paused: false)],
                log: [MexericaPersonLogEntry(id: "44444444-4444-4444-8444-444444444444", at: "2026-12-20T10:00:00Z", text: "Falou hoje", sessionId: nil)]
            )
        )

        let data = try JSONEncoder().encode(body)
        let root = try #require(try JSONSerialization.jsonObject(with: data) as? [String: Any])
        let fields = try #require(root["fields"] as? [String: Any])

        // Optional schema fields omitted when nil
        #expect(fields["contact"] == nil)

        // Required nullable fields MUST be present with NSNull()
        let dates = try #require(fields["dates"] as? [[String: Any]])
        #expect(dates.count == 1)
        #expect(dates[0].keys.contains("year"))
        #expect(dates[0]["year"] is NSNull)

        let routines = try #require(fields["routines"] as? [[String: Any]])
        #expect(routines.count == 1)
        #expect(routines[0].keys.contains("lastDone"))
        #expect(routines[0]["lastDone"] is NSNull)

        let log = try #require(fields["log"] as? [[String: Any]])
        #expect(log.count == 1)
        #expect(!log[0].keys.contains("sessionId"))
    }

    @Test func towerContractParsesNextCursorAndStoreTracksReadFailure() async throws {
        let paged = try BergaContract.waiting(Data(#"{"items":[],"proposals":[],"requests":[],"nextCursor":"c2"}"#.utf8))
        #expect(paged.hasMore == true)
        let single = try BergaContract.waiting(Data(#"{"items":[],"proposals":[],"requests":[],"nextCursor":null}"#.utf8))
        #expect(single.hasMore == false)

        final class FailingSource: BergaSource, @unchecked Sendable {
            var fail = true
            func checkSupport() async -> Bool { true }
            func waiting(cursor: String?) async throws -> BergaWaiting {
                if fail { throw URLError(.timedOut) }
                if cursor == nil { return BergaWaiting(nextCursor: "c2") }
                #expect(cursor == "c2")
                return BergaWaiting(attention: [BergaAttention(id: "task:t2", title: "Roteiro", sessionId: "t2")])
            }
            func openChat(locale: String) async throws -> String { "s1" }
            func answer(_ proposalId: String, accept: Bool) async throws {}
            func change(_ request: BergaRequest, action: BergaAction) async throws -> Bool { true }
        }

        let source = FailingSource()
        let store = MexericaBergaStore()
        store.use(source, scope: "t1\u{0}tok")
        await store.refresh()
        #expect(store.enabled == true)
        #expect(store.lastReadFailed == true)
        #expect(store.waiting.hasContent == false)

        source.fail = false
        await store.refresh()
        #expect(store.lastReadFailed == false)
        #expect(store.waiting.hasMore)
        source.fail = true
        await store.loadMore()
        #expect(store.lastReadFailed && store.waiting.hasMore)
        source.fail = false
        await store.loadMore()
        #expect(store.waiting.attention.map(\.sessionId) == ["t2"])
        #expect(!store.lastReadFailed && !store.waiting.hasMore)
    }
}
