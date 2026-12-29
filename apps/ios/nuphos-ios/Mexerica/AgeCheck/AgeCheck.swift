#if os(iOS) && !NUPHOS_SHARE_EXTENSION
import DeclaredAgeRange
import SwiftUI

/// Asks the system for the person's age range when the app opens and keeps only whether the app opens.
@MainActor @Observable
final class AgeCheck {
    static let shared = AgeCheck()

    private(set) var verdict = AgeCheckPolicy.Verdict.opens
    private(set) var asking = false
    @ObservationIgnored private var asked = false
    @ObservationIgnored let policy: AgeCheckPolicy
    @ObservationIgnored private let read: @MainActor (AgeCheckPolicy) async -> AgeAnswer

    init(policy: AgeCheckPolicy = .current, read: @escaping @MainActor (AgeCheckPolicy) async -> AgeAnswer = AgeCheck.system) {
        #if DEBUG
        // `-age-answer <under|13|16|18|declined|unavailable|not-required>` stands in for the system's
        // answer, and `-age-closes` closes the app to who gave none.
        let arguments = CommandLine.arguments
        if let at = arguments.firstIndex(of: "-age-answer"), at + 1 < arguments.count {
            let answer: AgeAnswer = switch arguments[at + 1] {
            case "under": .from(nil)
            case "declined": .declined
            case "unavailable": .unavailable
            case "not-required": .notRequired
            default: .from(Int(arguments[at + 1]))
            }
            var simulated = policy
            simulated.isOn = true
            if arguments.contains("-age-closes") {
                simulated.whenDeclined = .closes
                simulated.whenUnavailable = .closes
            }
            self.policy = simulated
            self.read = { _ in answer }
            return
        }
        #endif
        self.policy = policy
        self.read = read
    }

    /// Once per launch, however many windows open.
    func start() async {
        guard !asked else { return }
        asked = true
        await check()
    }

    func check() async {
        guard policy.isOn, !asking else { return }
        asking = true
        verdict = policy.verdict(await read(policy))
        asking = false
    }

    private static func system(_ policy: AgeCheckPolicy) async -> AgeAnswer {
        guard #available(iOS 26.2, *) else { return .unavailable }
        do {
            if policy.places == .whereTheLawAsks, try await !lawAsks() { return .notRequired }
            guard let window = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first,
                  var top = window.rootViewController else { return .unavailable }
            while let next = top.presentedViewController { top = next }
            let gates = AgeCheckPolicy.gates
            switch try await AgeRangeService.shared.requestAgeRange(ageGates: gates.0, gates.1, gates.2, in: top) {
            case .sharing(let range): return .from(range.lowerBound)
            case .declinedSharing: return .declined
            @unknown default: return .unavailable
            }
        } catch {
            return .unavailable
        }
    }

    @available(iOS 26.2, *)
    private static func lawAsks() async throws -> Bool {
        if #available(iOS 26.4, *) {
            return try await AgeRangeService.shared.requiredRegulatoryFeatures.contains(.declaredAgeRangeRequired)
        }
        return try await AgeRangeService.shared.isEligibleForAgeFeatures
    }
}

extension View {
    /// Shows why the app does not open in place of this view, when the age check says so.
    func mexericaAgeCheck() -> some View { modifier(AgeCheckGate()) }
}

private struct AgeCheckGate: ViewModifier {
    private let check = AgeCheck.shared

    func body(content: Content) -> some View {
        Group {
            if check.verdict == .opens { content } else { AgeCheckView(check: check) }
        }
        .task { await check.start() }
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
