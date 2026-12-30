#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import DeclaredAgeRange
import SwiftUI

/// Asks the system for the person's age range when the app opens and keeps only whether the app opens.
@MainActor @Observable
final class AgeCheck {
    static let shared = AgeCheck()

    private(set) var verdict = AgeCheckPolicy.Verdict.opens
    private(set) var asking = false
    /// Nothing of the app shows before the first answer.
    private(set) var waiting: Bool
    @ObservationIgnored private var answered = false
    @ObservationIgnored let policy: AgeCheckPolicy
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let read: @MainActor (AgeCheckPolicy) async -> AgeAnswer

    init(policy: AgeCheckPolicy = .current, defaults: UserDefaults = AgeCheckDoor.shared,
         read: @escaping @MainActor (AgeCheckPolicy) async -> AgeAnswer = AgeCheck.system) {
        self.defaults = defaults
        #if DEBUG
        // `-age-answer <under|under18|13|15|16|18|declined|unavailable|not-required>` stands in for the system's
        // answer (under18 and 15 are ranges that hold the minimum age inside), and `-age-closes` closes the app to who gave none.
        let arguments = CommandLine.arguments
        if let at = arguments.firstIndex(of: "-age-answer"), at + 1 < arguments.count {
            let answer: AgeAnswer = switch arguments[at + 1] {
            case "under": .range(from: nil, to: 13)
            case "under18": .range(from: nil, to: 18)
            case "13": .range(from: 13, to: 16)
            case "15": .range(from: 15, to: 18)
            case "16": .range(from: 16, to: 18)
            case "declined": .declined
            case "unavailable": .unavailable
            case "not-required": .notRequired
            default: .range(from: 18, to: nil)
            }
            var simulated = policy
            simulated.isOn = true
            if arguments.contains("-age-closes") {
                simulated.whenDeclined = .closes
                simulated.whenUnavailable = .closes
            }
            self.policy = simulated
            self.read = { _ in answer }
            waiting = true
            return
        }
        #endif
        self.policy = policy
        self.read = read
        waiting = policy.isOn
    }

    /// Whether the rest of this process may act for the person now.
    var opens: Bool { !waiting && verdict == .opens }

    /// On opening, however many windows do, and on coming back while the system gave no answer.
    func start() async {
        if !answered { await check() }
    }

    func check() async {
        guard policy.isOn, !asking else { return }
        asking = true
        let answer = await read(policy)
        answered = answer != .unavailable
        verdict = policy.verdict(answer)
        AgeCheckDoor.keep(verdict == .opens, in: defaults)
        waiting = false
        asking = false
    }

    private static func system(_ policy: AgeCheckPolicy) async -> AgeAnswer {
        guard #available(iOS 26.2, *) else { return .unavailable }
        do {
            if policy.places == .whereTheLawAsks {
                guard let asks = await inTime(.seconds(5), lawAsks) else { return .unavailable }
                if !asks { return .notRequired }
            }
            guard let top = await topController() else { return .unavailable }
            let gates = AgeCheckPolicy.gates
            switch try await AgeRangeService.shared.requestAgeRange(ageGates: gates.0, gates.1, gates.2, in: top) {
            case .sharing(let range): return .range(from: range.lowerBound, to: range.upperBound)
            case .declinedSharing: return .declined
            @unknown default: return .unavailable
            }
        } catch {
            return .unavailable
        }
    }

    /// The list of features can come empty where a newer law applies, so either answer is enough:
    /// https://developer.apple.com/forums/thread/815952
    @available(iOS 26.2, *)
    private static func lawAsks() async throws -> Bool {
        var failure: Error?
        do {
            if try await AgeRangeService.shared.isEligibleForAgeFeatures { return true }
        } catch { failure = error }
        if #available(iOS 26.4, *),
           try await AgeRangeService.shared.requiredRegulatoryFeatures.contains(.declaredAgeRangeRequired) { return true }
        if let failure { throw failure }
        return false
    }

    /// The answer, or nil on a failure or past the limit, so the opening screen never stays for good.
    static func inTime(_ limit: Duration, _ ask: @escaping @MainActor () async throws -> Bool) async -> Bool? {
        let (answers, answer) = AsyncStream.makeStream(of: Bool?.self)
        let asking = Task { @MainActor in answer.yield(try? await ask()) }
        let waiting = Task {
            try? await Task.sleep(for: limit)
            answer.yield(nil)
        }
        defer {
            asking.cancel()
            waiting.cancel()
        }
        for await first in answers { return first }
        return nil
    }

    /// The window can take a moment to be ready on opening.
    private static func topController() async -> UIViewController? {
        for _ in 0..<20 {
            let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
            if var top = window?.rootViewController {
                while let next = top.presentedViewController { top = next }
                return top
            }
            try? await Task.sleep(for: .milliseconds(100))
        }
        return nil
    }
}

extension View {
    /// Shows why the app does not open in place of this view, when the age check says so.
    func mexericaAgeCheck() -> some View { modifier(AgeCheckGate()) }
}

private struct AgeCheckGate: ViewModifier {
    @Environment(\.scenePhase) private var scenePhase
    @State private var left = false
    private let check = AgeCheck.shared

    func body(content: Content) -> some View {
        Group {
            if check.waiting { SplashView() } else if check.verdict == .opens { content } else { AgeCheckView(check: check) }
        }
        .task { await check.start() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { left = true }
            guard phase == .active, left else { return }
            left = false
            Task { await check.start() }
        }
    }
}

private struct AgeCheckView: View {
    @Environment(AuthSession.self) private var session
    @Environment(\.locale) private var locale
    let check: AgeCheck
    @State private var showAccount = false

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                Image("figurinha-berga-pensando").resizable().scaledToFit()
                    .frame(width: 84, height: 84)
                    .accessibilityHidden(true)
                Group {
                    if check.verdict == .tooYoung {
                        Text("Mexerica is for people aged \(check.policy.minimumAge) and over")
                    } else {
                        Text("We could not confirm your age range")
                    }
                }
                .font(.title3.weight(.semibold)).foregroundStyle(Theme.heading)
                .accessibilityAddTraits(.isHeader)
                Group {
                    if check.verdict == .tooYoung {
                        Text("The age range on your Apple Account is below that, so the app cannot open. Mexerica does not save or send your age range.")
                    } else {
                        Text("Mexerica needs your age range to open. Check it in your Apple Account settings or update the system, then try again.")
                    }
                }
                .font(.subheadline).foregroundStyle(Theme.body)
            }
            .multilineTextAlignment(.center)
            .padding(.horizontal, 24).padding(.top, 72).padding(.bottom, 20)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                Button { Task { await check.check() } } label: { Text("Check again").frame(maxWidth: .infinity) }
                    .buttonStyle(DesignPrimaryButtonStyle())
                    .disabled(check.asking)
                Group {
                    if let support = AboutLinks.forLocale(locale.identifier).first(where: { $0.id == .support }) {
                        Link("Contact support", destination: support.url)
                    }
                    if session.user != nil {
                        Button("Manage my account") { showAccount = true }
                    }
                }
                .font(.subheadline.weight(.medium)).foregroundStyle(Theme.muted).frame(minHeight: 44)
            }
            .padding(.horizontal, 24).padding(.vertical, 8)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
            .background(Theme.canvas)
        }
        .background(Theme.canvas)
        .sheet(isPresented: $showAccount) {
            if let user = session.user { ProfileSheet(user: user) }
        }
    }
}
#endif
