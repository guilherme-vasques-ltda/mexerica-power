#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import CarPlay
import UIKit

/// Mexerica in the car: a list of the person's Bots with Berga first, and the system's voice screen
/// while one of them is on a call. Built from the system's templates only. The screen never shows what
/// was said, a conversation's title or a card's text: names, counts and state, and the rest is spoken.
@available(iOS 26.4, *)
@MainActor
@objc(MexericaCarPlayScene)
final class MexericaCarPlayScene: NSObject, CPTemplateApplicationSceneDelegate, CPInterfaceControllerDelegate {
    private var interface: CPInterfaceController?
    private lazy var list = CPListTemplate(title: "Mexerica", sections: [])
    private var account: CarPlayAccount?
    private var call: CarPlayCall?
    private var voice: CPVoiceControlTemplate?
    private var loads = 0

    func templateApplicationScene(_ templateApplicationScene: CPTemplateApplicationScene,
                                  didConnect interfaceController: CPInterfaceController) {
        interface = interfaceController
        interfaceController.delegate = self
        interfaceController.setRootTemplate(list, animated: false, completion: nil)
        Task { await reload() }
    }

    func templateApplicationScene(_ templateApplicationScene: CPTemplateApplicationScene,
                                  didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        hangUp(.disconnected)
        interface = nil
    }

    /// The list is read again each time the person comes back to it, never on a timer while driving.
    func templateDidAppear(_ aTemplate: CPTemplate, animated: Bool) {
        if aTemplate === list, call == nil { Task { await reload() } }
    }

    /// The voice screen closed, by the system's own button too: the call ends with it.
    func templateDidDisappear(_ aTemplate: CPTemplate, animated: Bool) {
        if let voice, aTemplate === voice { hangUp() }
    }

    // MARK: The list

    private func reload() async {
        loads += 1
        let load = loads
        #if DEBUG
        if CarPlayPreview.on { return show(CarPlayPreview.list) }
        #endif
        guard let account = CarPlayAccount.current() else {
            self.account = nil
            return show(CarPlayList(), empty: CarPlayFailure.signedOut.words)
        }
        // Another sign-in than the one listed: its rows go at once, before anything is read.
        let changed = self.account?.signIn != account.signIn
        self.account = account
        let limit = min(CPListTemplate.maximumItemCount, CarPlayList.floor)
        let bots = CarPlayAccount.bots()
        if changed || list.sections.isEmpty { show(CarPlayList(teamId: account.teamId, berga: nil, bots: bots, limit: limit)) }
        let berga = await account.bergaWaiting()
        guard load == loads else { return }
        // The account changed while Berga was read: what was read is another person's, and is dropped.
        guard CarPlayGate.holds(account.signIn, active: CarPlayAccount.current()?.signIn) else { return await reload() }
        show(CarPlayList(teamId: account.teamId, berga: berga, bots: bots, limit: limit))
    }

    private func show(_ rows: CarPlayList, empty: String? = nil) {
        list.emptyViewTitleVariants = [empty ?? String(localized: "No Bots yet")]
        list.updateSections([
            CPListSection(items: rows.main.map(item), header: rows.main.isEmpty ? nil : CarPlayWords.mainSection, sectionIndexTitle: nil),
            CPListSection(items: rows.bots.map(item), header: rows.bots.isEmpty ? nil : CarPlayWords.botsSection, sectionIndexTitle: nil),
        ].filter { !$0.items.isEmpty })
    }

    private func item(_ row: CarPlayRow) -> CPListItem {
        let item = CPListItem(text: row.title, detailText: row.detail)
        item.handler = { [weak self] _, done in
            Task { @MainActor in self?.start(row) }
            done()
        }
        return item
    }

    // MARK: The call

    private func start(_ row: CarPlayRow) {
        guard call == nil, voice == nil, let interface else { return }
        #if DEBUG
        let preview = CarPlayPreview.on
        #else
        let preview = false
        #endif
        // The list may be older than the iPhone's account: a row of another sign-in calls nobody.
        let active = preview ? nil : CarPlayAccount.current()
        let attempt = active.map { LiveCallDiagnostics.begin(for: $0.token, origin: .carPlay) }
        guard preview || CarPlayGate.mayCall(row, listed: account?.signIn, active: active?.signIn) else {
            attempt?.finish(.failed(.signedOut))
            account = nil
            show(CarPlayList(), empty: active == nil ? CarPlayFailure.signedOut.words : nil)
            Task { await reload() }
            return
        }
        let end = CPButton(image: Self.symbol("phone.down.fill")) { [weak self] _ in
            Task { @MainActor in await self?.close() }
        }
        let states = CarPlayVoiceState.allCases.map { state in
            let shown = CPVoiceControlState(identifier: state.rawValue, titleVariants: [state.title],
                                            image: Self.symbol(Self.symbols[state] ?? "waveform"), repeats: false)
            shown.actionButtons = [end]
            return shown
        }
        let voice = CPVoiceControlTemplate(voiceControlStates: states)
        voice.leadingNavigationBarButtons = [CPBarButton(title: CarPlayWords.back) { [weak self] _ in
            Task { @MainActor in await self?.close() }
        }]
        self.voice = voice
        #if DEBUG
        if CarPlayPreview.on {
            Task { _ = try? await interface.presentTemplate(voice, animated: true) }
            return CarPlayPreview.play { [weak self] state in self?.changed(state, nil) }
        }
        #endif
        guard let account, let attempt else { return }
        let call = CarPlayCall(account: account, row: row, attempt: attempt) { [weak self] state, failure in self?.changed(state, failure) }
        self.call = call
        Task {
            // No call without the screen that ends it: the microphone opens only once it is shown.
            let presented = try? await interface.presentTemplate(voice, animated: true)
            guard CarPlayGate.mayOpenAudio(presented: presented, connected: self.interface === interface,
                                           sameCall: self.call === call && self.voice === voice) else {
                if self.call === call {
                    hangUp(presented == true ? .hangUp : .screenUnavailable)
                }
                return
            }
            call.start()
        }
    }

    private func changed(_ state: CarPlayVoiceState, _ failure: CarPlayFailure?) {
        guard let voice else { return }
        voice.activateVoiceControlState(withIdentifier: state.rawValue)
        guard state == .ended else { return }
        Task {
            await close()
            if let failure { await alert(failure) }
        }
    }

    /// Ends the call and takes the voice screen away; the microphone is released with the call.
    private func close() async {
        let shown = voice != nil
        hangUp()
        guard shown, let interface else { return }
        _ = try? await interface.dismissTemplate(animated: true)
    }

    /// One short sentence and a way out, never a request to pick up the iPhone.
    private func alert(_ failure: CarPlayFailure) async {
        guard let interface else { return }
        let ok = CPAlertAction(title: CarPlayWords.ok, style: .cancel) { [weak self] _ in
            Task { @MainActor in _ = try? await self?.interface?.dismissTemplate(animated: true) }
        }
        _ = try? await interface.presentTemplate(CPAlertTemplate(titleVariants: [failure.words], actions: [ok]), animated: true)
    }

    private func hangUp(_ exit: CarPlayCall.Exit = .hangUp) {
        call?.end(exit)
        call = nil
        voice = nil
    }

    private static let symbols: [CarPlayVoiceState: String] = [
        .connecting: "ellipsis", .listening: "mic.fill", .speaking: "waveform", .working: "hourglass", .ended: "phone.down.fill",
    ]

    private static func symbol(_ name: String) -> UIImage {
        UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: 72, weight: .medium)) ?? UIImage()
    }
}

#if DEBUG
/// `-carplay-preview`: made-up Bots and a call that only walks through its states, for the simulator's
/// screenshots. No sign-in, no server and no microphone.
@MainActor
enum CarPlayPreview {
    static var on: Bool { CommandLine.arguments.contains("-carplay-preview") }

    static var list: CarPlayList {
        CarPlayList(teamId: "preview", berga: 2, bots: [
            CarPlayBot(teamId: "preview", botId: "finance", name: "Finance Bot", state: .working),
            CarPlayBot(teamId: "preview", botId: "support", name: "Support Bot", state: .waiting),
            CarPlayBot(teamId: "preview", botId: "calendar", name: "Calendar Bot", state: .idle),
        ])
    }

    static func play(_ show: @escaping (CarPlayVoiceState) -> Void) {
        Task {
            for state in [CarPlayVoiceState.connecting, .listening, .working, .speaking, .listening] {
                show(state)
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }
}
#endif
#endif
