#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import CarPlay
import UIKit

/// Mexerica in the car: three tabs, the person's Bots by their faces with Berga first, what waits for
/// an answer and what is at work, and the system's voice screen while one of them is on a call. A
/// request that waits is read out in the call, and only then may it be approved. Built from the
/// system's templates only. The screen never shows what was said, a conversation's title or a card's
/// text: faces, names, counts, times and state, and the rest is spoken.
@available(iOS 26.4, *)
@MainActor
@objc(MexericaCarPlayScene)
final class MexericaCarPlayScene: NSObject, CPTemplateApplicationSceneDelegate, CPInterfaceControllerDelegate, CPTabBarTemplateDelegate {
    private var interface: CPInterfaceController?
    private lazy var bots = Self.tab(CarPlayWords.botsSection, "bubble.left.and.bubble.right.fill")
    private lazy var waiting = Self.tab(CarPlayWords.forYou, "bell.fill")
    private lazy var jobs = Self.tab(CarPlayWords.jobs, "hammer.fill")
    private lazy var tabs = CPTabBarTemplate(templates: [bots, waiting, jobs])
    private var account: CarPlayAccount?
    private var call: CarPlayCall?
    private var voice: CPVoiceControlTemplate?
    /// The state on the voice screen, so one already there is not shown again.
    private var screen: CarPlayScreen?
    private var loads = 0
    private var readAt = Date.distantPast
    /// The version of the calls that read what waits, nil where the server has none.
    private var cards: Int?

    func templateApplicationScene(_ templateApplicationScene: CPTemplateApplicationScene,
                                  didConnect interfaceController: CPInterfaceController) {
        interface = interfaceController
        interfaceController.delegate = self
        tabs.delegate = self
        interfaceController.setRootTemplate(tabs, animated: false, completion: nil)
        Task { await reload() }
    }

    func templateApplicationScene(_ templateApplicationScene: CPTemplateApplicationScene,
                                  didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        hangUp(.disconnected)
        interface = nil
    }

    /// The lists are read again each time the person comes back to them, never on a timer while driving.
    func templateDidAppear(_ aTemplate: CPTemplate, animated: Bool) {
        if [tabs, bots, waiting, jobs].contains(where: { $0 === aTemplate }), call == nil { Task { await reload() } }
    }

    func tabBarTemplate(_ tabBarTemplate: CPTabBarTemplate, didSelect selectedTemplate: CPTemplate) {
        // Going from tab to tab shows what was just read.
        if call == nil, Date.now.timeIntervalSince(readAt) > 10 { Task { await reload() } }
    }

    /// The voice screen closed, by the system's own button too: the call ends with it.
    func templateDidDisappear(_ aTemplate: CPTemplate, animated: Bool) {
        if let voice, aTemplate === voice { hangUp() }
    }

    // MARK: The tabs

    private func reload() async {
        loads += 1
        let load = loads
        #if DEBUG
        if CarPlayPreview.on {
            cards = 1
            return show(CarPlayPreview.board)
        }
        #endif
        guard let account = CarPlayAccount.current() else {
            self.account = nil
            return show(CarPlayBoard(), empty: CarPlayFailure.signedOut.words)
        }
        // Another sign-in than the one listed: its rows go at once, before anything is read.
        let changed = self.account?.signIn != account.signIn
        self.account = account
        readAt = .now
        // What the phone listed last, by faces and names, until the server answers.
        if changed || bots.sections.isEmpty {
            show(CarPlayBoard(teamId: account.teamId, berga: nil, bots: CarPlayAccount.bots(), waiting: [], jobs: [], now: .now, limit: limit))
        }
        async let berga = account.bergaWaiting()
        async let source = account.board()
        async let offer: Void = VoiceOffer.shared.refresh(token: account.token, consent: true)
        let (proposals, read, _) = await (berga, source, offer)
        guard load == loads else { return }
        // The account changed while the lists were read: what was read is another person's, and is dropped.
        guard CarPlayGate.holds(account.signIn, active: CarPlayAccount.current()?.signIn) else { return await reload() }
        cards = VoiceOffer.shared.capabilities(for: account.token, consent: true)?.relay?.cards
        show(CarPlayBoard(teamId: account.teamId, berga: proposals, bots: read?.bots ?? CarPlayAccount.bots(),
                          waiting: read?.waiting ?? [], jobs: read?.jobs ?? [], now: .now, limit: limit),
             unread: read == nil)
    }

    /// Rows a tab may list. The faces at the top of Bots take one of them.
    private var limit: Int { min(CPListTemplate.maximumItemCount, CarPlayList.floor) }

    /// `empty` replaces what each empty tab says; `unread` is a server that did not answer, which is never "nothing".
    private func show(_ board: CarPlayBoard, empty: String? = nil, unread: Bool = false) {
        let missing = empty ?? (unread ? CarPlayFailure.offline.words : nil)
        bots.emptyViewTitleVariants = [empty ?? String(localized: "No Bots yet")]
        waiting.emptyViewTitleVariants = [missing ?? CarPlayWords.nothingWaits]
        jobs.emptyViewTitleVariants = [missing ?? CarPlayWords.nothingRuns]

        let quick = board.bots.quick
        bots.updateSections([
            CPListSection(items: quick.isEmpty ? [] : [faces(quick)], header: nil, sectionIndexTitle: nil),
            CPListSection(items: board.bots.bots.prefix(limit - 1).map(item), header: CarPlayWords.yourBots, sectionIndexTitle: nil),
        ].filter { !$0.items.isEmpty })
        waiting.updateSections(board.waiting.isEmpty ? [] : [
            CPListSection(items: board.waiting.map(item), header: CarPlayWords.waiting(board.waitingCount), sectionIndexTitle: nil),
        ])
        jobs.updateSections(board.jobs.isEmpty ? [] : [
            CPListSection(items: board.jobs.map(item), header: CarPlayWords.workingNow(board.jobsCount), sectionIndexTitle: nil),
        ])
        waiting.showsTabBadge = !board.waiting.isEmpty
    }

    private static func tab(_ title: String, _ symbol: String) -> CPListTemplate {
        let list = CPListTemplate(title: title, sections: [])
        list.tabTitle = title
        list.tabImage = UIImage(systemName: symbol)
        return list
    }

    private var scale: CGFloat { interface?.carTraitCollection.displayScale ?? 2 }

    /// Faces side by side, one tap to talk.
    private func faces(_ rows: [CarPlayRow]) -> CPListImageRowItem {
        let side = CPListImageRowItemElement.maximumImageSize.height
        let item = CPListImageRowItem(text: CarPlayWords.tapToTalk, elements: rows.map {
            CPListImageRowItemRowElement(image: CarPlayFaces.image($0.face, mark: $0.mark, side: side, scale: scale), title: $0.title, subtitle: nil)
        }, allowsMultipleLines: false)
        item.listImageRowHandler = { [weak self] _, index, done in
            Task { @MainActor in if rows.indices.contains(index) { self?.start(rows[index]) } }
            done()
        }
        return item
    }

    private func item(_ row: CarPlayRow) -> CPListItem {
        let side = CPListItem.maximumImageSize.height
        let item = CPListItem(text: row.title, detailText: row.detail, image: CarPlayFaces.image(row.face, mark: row.mark, side: side, scale: scale))
        item.isEnabled = CarPlayGate.opens(row, cards: cards)
        guard item.isEnabled else { return item }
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
            show(CarPlayBoard(), empty: active == nil ? CarPlayFailure.signedOut.words : nil)
            Task { await reload() }
            return
        }
        let voice = CPVoiceControlTemplate(voiceControlStates: states(for: row))
        voice.leadingNavigationBarButtons = [CPBarButton(title: CarPlayWords.back) { [weak self] _ in
            Task { @MainActor in await self?.close() }
        }]
        self.voice = voice
        screen = nil
        #if DEBUG
        if CarPlayPreview.on {
            Task { _ = try? await interface.presentTemplate(voice, animated: true) }
            return CarPlayPreview.play(row) { [weak self] state in self?.changed(state, nil) }
        }
        #endif
        guard let account, let attempt else { return }
        let call = CarPlayCall(account: account, row: row, attempt: attempt) { [weak self] state, failure in self?.changed(state, failure) }
        self.call = call
        call.prepare()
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

    /// The screen of an ordinary call says who is talking; the one of a request says how far it was read.
    /// The Bot's face is on every state.
    private func states(for row: CarPlayRow) -> [CPVoiceControlState] {
        let face = CarPlayFaces.image(row.face, side: 150, scale: scale)
        func state(_ id: String, _ title: String, _ buttons: [CarPlayAsk.Button]) -> CPVoiceControlState {
            let shown = CPVoiceControlState(identifier: id, titleVariants: [title], image: face, repeats: false)
            shown.actionButtons = buttons.map(button)
            return shown
        }
        guard case .waiting(_, _, let kind) = row.target else {
            return CarPlayVoiceState.allCases.map { state($0.rawValue, $0.title, [.end]) }
        }
        return CarPlayAsk.states(kind).map {
            state($0.rawValue, CarPlayWords.title($0, kind, name: row.title), CarPlayAsk.buttons($0, kind))
        }
    }

    private func button(_ button: CarPlayAsk.Button) -> CPButton {
        let (symbol, title) = switch button {
        case .refuse: ("xmark", CarPlayWords.refuse)
        case .approve: ("checkmark", CarPlayWords.approve)
        case .later: ("phone.down.fill", CarPlayWords.later)
        case .end: ("phone.down.fill", CarPlayWords.end)
        }
        let shown = CPButton(image: Self.symbol(symbol)) { [weak self] _ in
            Task { @MainActor in
                switch button {
                case .refuse, .approve: self?.call?.press(button)
                case .later, .end: await self?.close()
                }
            }
        }
        shown.title = title
        return shown
    }

    private func changed(_ screen: CarPlayScreen, _ failure: CarPlayFailure?) {
        guard let voice, screen != self.screen else { return }
        self.screen = screen
        // A screen that reads requests has no state for the end: it only closes.
        if screen != .over { voice.activateVoiceControlState(withIdentifier: screen.id) }
        guard screen == .over else { return }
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
        screen = nil
    }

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

    static var board: CarPlayBoard {
        let finance = CarPlayBot(teamId: "preview", botId: "finance", name: "Finance Bot", state: .working)
        let support = CarPlayBot(teamId: "preview", botId: "support", name: "Support Bot", state: .waiting)
        let buying = CarPlayBot(teamId: "preview", botId: "buying", name: "Buying Bot", state: .waiting)
        let calendar = CarPlayBot(teamId: "preview", botId: "calendar", name: "Calendar Bot", state: .idle)
        func who(_ bot: CarPlayBot) -> CarPlayWho { CarPlayWho(name: bot.name, face: bot.face) }
        return CarPlayBoard(teamId: "preview", berga: 0, bots: [finance, support, buying, calendar], waiting: [
            CarPlayWaiting(teamId: "preview", sessionId: "support", kind: .approval, who: who(support), since: .now.addingTimeInterval(-190)),
            CarPlayWaiting(teamId: "preview", sessionId: "buying", kind: .question, who: who(buying), since: .now.addingTimeInterval(-730)),
        ], jobs: [CarPlayJob(teamId: "preview", talksTo: "finance", who: who(finance), since: .now.addingTimeInterval(-250))], now: .now)
    }

    static func play(_ row: CarPlayRow, _ show: @escaping (CarPlayScreen) -> Void) {
        let states: [CarPlayScreen] = switch row.target {
        case .waiting(_, _, .approval): [.ask(.connecting), .ask(.reading), .ask(.deciding), .ask(.approved)]
        case .waiting(_, _, .question): [.ask(.connecting), .ask(.reading), .ask(.asking), .ask(.answered)]
        case .berga, .bot: [.voice(.connecting), .voice(.listening), .voice(.working), .voice(.speaking), .voice(.listening)]
        }
        Task {
            for state in states {
                show(state)
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }
}
#endif
#endif
