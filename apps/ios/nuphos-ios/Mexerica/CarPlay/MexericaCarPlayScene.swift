#if os(iOS) && canImport(CarPlay) && !NUPHOS_SHARE_EXTENSION
import CarPlay
import UIKit

/// Mexerica in the car: three tabs, the person's Bots by their faces with Berga first, what waits for
/// an answer and what is at work, and the system's voice screen while one of them is on a call. From
/// iOS 27 that screen lies over the tabs and, since it covers their bar, leads to each of them; before
/// it, it takes the whole display, and leaving it for the tabs keeps the call with the microphone
/// paused, since Apple allows recording only with that screen.
/// A request that waits is read out in the call, and only then may it be approved. Built from the
/// system's templates only. The screen never shows what was said, a conversation's title or a card's
/// text: faces, names, counts, times and state, and the rest is spoken.
@available(iOS 26.4, *)
@MainActor
@objc(MexericaCarPlayScene)
final class MexericaCarPlayScene: NSObject, CPTemplateApplicationSceneDelegate, CPInterfaceControllerDelegate, CPTabBarTemplateDelegate {
    private var interface: CPInterfaceController?
    private weak var scene: CPTemplateApplicationScene?
    private let card = CarPlayCallCard()
    private lazy var bots = Self.tab(CarPlayWords.botsSection, "bubble.left.and.bubble.right.fill")
    private lazy var waiting = Self.tab(CarPlayWords.forYou, "bell.fill")
    private lazy var jobs = Self.tab(CarPlayWords.jobs, "hammer.fill")
    private lazy var tabs = CPTabBarTemplate(templates: [bots, waiting, jobs])
    private var account: CarPlayAccount?
    private var call: CarPlayCall?
    /// The row of the call under way, and the one of what waits while it is read inside that call.
    private var talking: CarPlayRow?
    private var asked: CarPlayRow?
    /// The voice screen now shown. Its `userInfo` is the row it is about.
    private var voice: CPVoiceControlTemplate?
    /// false while the person is on the tabs with the voice screen away.
    private var wantsVoice = true
    private var settling: Task<Void, Never>?
    private var leaving: Task<Void, Never>?
    /// The state on the voice screen, so one already there is not shown again.
    private var screen: CarPlayScreen?
    /// Whether what waits opens inside the call under way.
    private var reads = false
    private var board = CarPlayBoard()
    private var missing: String?
    private var noBots: String?
    private var loads = 0
    private var readAt = Date.distantPast
    /// The version of the calls that read what waits, nil where the server has none.
    private var cards: Int?

    func templateApplicationScene(_ templateApplicationScene: CPTemplateApplicationScene,
                                  didConnect interfaceController: CPInterfaceController) {
        interface = interfaceController
        scene = templateApplicationScene
        interfaceController.delegate = self
        tabs.delegate = self
        interfaceController.setRootTemplate(tabs, animated: false, completion: nil)
        Task { await reload() }
    }

    func templateApplicationScene(_ templateApplicationScene: CPTemplateApplicationScene,
                                  didDisconnectInterfaceController interfaceController: CPInterfaceController) {
        hangUp(.disconnected)
        voice = nil
        interface = nil
    }

    /// Back from another app in the car, by the call's card too: at the call.
    func sceneWillEnterForeground(_ scene: UIScene) {
        Task { await comeBack() }
    }

    /// The lists are read again each time the person comes back to them, never on a timer while driving.
    func templateDidAppear(_ aTemplate: CPTemplate, animated: Bool) {
        if [tabs, bots, waiting, jobs].contains(where: { $0 === aTemplate }), talking == nil || stale { Task { await reload() } }
        if let voice, aTemplate === voice { leaving?.cancel() }
        // A voice screen the system had put away is back.
        if talking != nil, voice == nil, let back = aTemplate as? CPVoiceControlTemplate {
            voice = back
            Task { await comeBack() }
        }
    }

    func tabBarTemplate(_ tabBarTemplate: CPTabBarTemplate, didSelect selectedTemplate: CPTemplate) {
        // Going from tab to tab shows what was just read.
        if stale { Task { await reload() } }
    }

    private var stale: Bool { Date.now.timeIntervalSince(readAt) > 10 }

    /// The voice screen went away on its own: the call goes on without the microphone, and the tabs say so.
    /// Another app opened in the car is not that: the screen is still up in this one, and the call goes on whole.
    func templateDidDisappear(_ aTemplate: CPTemplate, animated: Bool) {
        guard let voice, aTemplate === voice else { return }
        leaving?.cancel()
        leaving = Task {
            // The scene says that it left only after its screen did.
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled, self.voice === voice, scene?.activationState == .foregroundActive else { return }
            self.voice = nil
            away()
        }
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
        self.board = board
        noBots = empty
        missing = empty ?? (unread ? CarPlayFailure.offline.words : nil)
        draw()
    }

    /// The card on the car's Dashboard: who, for how long and how many things wait.
    private func tell() {
        guard let talking else { return }
        let live = switch screen {
        case nil, .voice(.connecting), .ask(.connecting): false
        default: true
        }
        card.show(talking.title, live: live, waiting: board.waitingCount)
    }

    private func draw() {
        tell()
        bots.emptyViewTitleVariants = [noBots ?? String(localized: "No Bots yet")]
        waiting.emptyViewTitleVariants = [missing ?? CarPlayWords.nothingWaits]
        jobs.emptyViewTitleVariants = [missing ?? CarPlayWords.nothingRuns]

        // The way back to a call whose voice screen is away leads every tab.
        let back = wantsVoice ? [] : talking.map { [CPListSection(items: [returning($0)], header: nil, sectionIndexTitle: nil)] } ?? []
        let room = limit - back.count
        let quick = board.bots.quick
        bots.updateSections(back + [
            CPListSection(items: quick.isEmpty ? [] : [faces(quick)], header: nil, sectionIndexTitle: nil),
            CPListSection(items: board.bots.bots.prefix(room - 1).map(item), header: CarPlayWords.yourBots, sectionIndexTitle: nil),
        ].filter { !$0.items.isEmpty })
        waiting.updateSections(back + (board.waiting.isEmpty ? [] : [
            CPListSection(items: board.waiting.prefix(room).map(item), header: CarPlayWords.waiting(board.waitingCount), sectionIndexTitle: nil),
        ]))
        jobs.updateSections(back + (board.jobs.isEmpty ? [] : [
            CPListSection(items: board.jobs.prefix(room).map(item), header: CarPlayWords.workingNow(board.jobsCount), sectionIndexTitle: nil),
        ]))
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
        item.isEnabled = talking == nil
        item.listImageRowHandler = { [weak self] _, index, done in
            Task { @MainActor in if rows.indices.contains(index) { self?.start(rows[index]) } }
            done()
        }
        return item
    }

    private func item(_ row: CarPlayRow) -> CPListItem {
        let side = CPListItem.maximumImageSize.height
        let item = CPListItem(text: row.title, detailText: row.detail, image: CarPlayFaces.image(row.face, mark: row.mark, side: side, scale: scale))
        item.isEnabled = talking == nil ? CarPlayGate.opens(row, cards: cards) : CarPlayGate.opensInCall(row, reads: reads)
        guard item.isEnabled else { return item }
        item.handler = { [weak self] _, done in
            Task { @MainActor in if self?.talking == nil { self?.start(row) } else { self?.join(row) } }
            done()
        }
        return item
    }

    private func returning(_ row: CarPlayRow) -> CPListItem {
        let side = CPListItem.maximumImageSize.height
        let item = CPListItem(text: row.title, detailText: CarPlayWords.inCall, image: CarPlayFaces.image(row.face, side: side, scale: scale))
        item.handler = { [weak self] _, done in
            Task { @MainActor in await self?.comeBack() }
            done()
        }
        return item
    }

    // MARK: The call

    private func start(_ row: CarPlayRow) {
        guard talking == nil, voice == nil, let interface else { return }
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
        talking = row
        screen = nil
        draw()
        #if DEBUG
        if CarPlayPreview.on {
            Task { await settle() }
            return CarPlayPreview.play(row) { [weak self] state in self?.changed(state, nil) }
        }
        #endif
        guard let account, let attempt else { return hangUp() }
        let call = CarPlayCall(account: account, row: row, attempt: attempt) { [weak self] state, failure in self?.changed(state, failure) }
        call.waitingChanged = { [weak self] in Task { await self?.reload() } }
        self.call = call
        call.prepare()
        Task {
            // No call without the screen that ends it: the microphone opens only once it is shown.
            await settle()
            let presented = voice?.userInfo as? CarPlayRow == row
            guard CarPlayGate.mayOpenAudio(presented: presented, connected: self.interface === interface, sameCall: self.call === call) else {
                if self.call === call {
                    hangUp(presented ? .hangUp : .screenUnavailable)
                    await settle()
                    draw()
                }
                return
            }
            call.start()
        }
    }

    /// Reads what waits inside the call under way.
    private func join(_ row: CarPlayRow) {
        guard asked == nil, CarPlayGate.opensInCall(row, reads: reads) else { return }
        #if DEBUG
        if CarPlayPreview.on {
            CarPlayPreview.play(row, then: .voice(.listening)) { [weak self] state in self?.changed(state, nil) }
        } else if call?.open(row) != true { return }
        #else
        guard call?.open(row) == true else { return }
        #endif
        asked = row
        screen = .ask(.connecting)
        draw()
        Task { await comeBack() }
    }

    /// Leaves what is read inside the call for later; the call goes on.
    private func leave() {
        #if DEBUG
        if CarPlayPreview.on { return changed(.voice(.listening), nil) }
        #endif
        call?.leave()
    }

    // MARK: The voice screen

    private static var overlays: Bool { if #available(iOS 27.0, *) { true } else { false } }

    /// Brings the voice screen to what the call is at now, one change at a time.
    private func settle() async {
        let before = settling
        let next = Task {
            await before?.value
            await bring()
        }
        settling = next
        await next.value
    }

    private func bring() async {
        let row = wantsVoice ? asked ?? talking : nil
        guard let interface, voice?.userInfo as? CarPlayRow != row else { return }
        if voice != nil {
            voice = nil
            if #available(iOS 27.0, *) {
                _ = try? await interface.hideOverlayTemplate(animated: true)
            } else {
                _ = try? await interface.dismissTemplate(animated: true)
            }
        }
        guard let row else { return }
        let next = CPVoiceControlTemplate(voiceControlStates: states(for: row))
        next.userInfo = row
        next.leadingNavigationBarButtons = leading(row)
        next.trailingNavigationBarButtons = overTabs(row) ? [bar("hammer.fill", to: jobs)] : []
        voice = next
        let shown = if #available(iOS 27.0, *) {
            try? await interface.showOverlayTemplate(next, animated: true)
        } else {
            try? await interface.presentTemplate(next, animated: true)
        }
        guard shown == true else {
            if voice === next { voice = nil }
            if call?.started == true { away() }
            return
        }
        activate()
    }

    private func activate() {
        guard let voice, let screen, voice.voiceControlStates.contains(where: { $0.identifier == screen.id }) else { return }
        voice.activateVoiceControlState(withIdentifier: screen.id)
    }

    /// An ordinary call shown over the tabs: its screen hides their bar, so it carries the way to each of them.
    private func overTabs(_ row: CarPlayRow) -> Bool {
        if case .waiting = row.target { false } else { Self.overlays }
    }

    /// Over the tabs it leads to Bots; elsewhere an ordinary call leads to For you without ending.
    private func leading(_ row: CarPlayRow) -> [CPBarButton] {
        if asked != nil { return [bar(CarPlayWords.back) { $0.leave() }] }
        if case .waiting = row.target { return [bar(CarPlayWords.back) { await $0.close() }] }
        return overTabs(row) ? [bar("bubble.left.and.bubble.right.fill", to: bots)] : [bar(CarPlayWords.forYou) { await $0.toForYou() }]
    }

    private func bar(_ symbol: String, to tab: CPListTemplate) -> CPBarButton {
        CPBarButton(image: UIImage(systemName: symbol) ?? UIImage()) { [weak self] _ in
            Task { @MainActor in self?.turn(to: tab) }
        }
    }

    /// Another tab under the voice screen; the call and its microphone go on.
    private func turn(to tab: CPListTemplate) {
        tabs.select(tab)
        if stale { Task { await reload() } }
    }

    private func bar(_ title: String, _ act: @escaping @MainActor (MexericaCarPlayScene) async -> Void) -> CPBarButton {
        CPBarButton(title: title) { [weak self] _ in
            Task { @MainActor in if let self { await act(self) } }
        }
    }

    private func toForYou() async {
        guard talking != nil else { return }
        away()
        tabs.select(waiting)
        await settle()
    }

    /// The call goes on with the voice screen away: the microphone waits and the tabs lead back to it.
    private func away() {
        wantsVoice = false
        call?.hold(true)
        draw()
    }

    private func comeBack() async {
        guard talking != nil else { return }
        wantsVoice = true
        await settle()
        if voice != nil { call?.hold(false) }
        draw()
    }

    /// The screen of an ordinary call says who is talking; the one of a request says how far it was read.
    /// The Bot's face is on every state.
    private func states(for row: CarPlayRow) -> [CPVoiceControlState] {
        let face = CarPlayFaces.image(row.face, side: 150, scale: scale)
        func state(_ id: String, _ title: String, _ buttons: [CPButton]) -> CPVoiceControlState {
            let shown = CPVoiceControlState(identifier: id, titleVariants: [title], image: face, repeats: false)
            shown.actionButtons = buttons
            return shown
        }
        guard case .waiting(_, _, let kind) = row.target else {
            return CarPlayVoiceState.allCases.map { state($0.rawValue, $0.title, (overTabs(row) ? [forYou()] : []) + [button(.end)]) }
        }
        let inCall = asked != nil
        return CarPlayAsk.states(kind).map {
            state($0.rawValue, CarPlayWords.title($0, kind, name: row.title), CarPlayAsk.buttons($0, kind, inCall: inCall).map(button))
        }
    }

    private func forYou() -> CPButton {
        let shown = CPButton(image: Self.symbol("bell.fill")) { [weak self] _ in
            Task { @MainActor in if let self { self.turn(to: self.waiting) } }
        }
        shown.title = CarPlayWords.forYou
        return shown
    }

    private func button(_ button: CarPlayAsk.Button) -> CPButton {
        let (symbol, title) = switch button {
        case .refuse: ("xmark", CarPlayWords.refuse)
        case .approve: ("checkmark", CarPlayWords.approve)
        case .later: (asked == nil ? "phone.down.fill" : "clock.fill", CarPlayWords.later)
        case .end: ("phone.down.fill", CarPlayWords.end)
        }
        let shown = CPButton(image: Self.symbol(symbol)) { [weak self] _ in
            Task { @MainActor in
                switch button {
                case .refuse, .approve: self?.call?.press(button)
                case .later where self?.asked != nil: self?.leave()
                case .later, .end: await self?.close()
                }
            }
        }
        shown.title = title
        return shown
    }

    private func changed(_ screen: CarPlayScreen, _ failure: CarPlayFailure?) {
        guard talking != nil, screen != self.screen else { return }
        self.screen = screen
        tell()
        // A screen that reads requests has no state for the end: it only closes.
        guard screen != .over else {
            Task {
                await close()
                if let failure { await alert(failure) }
            }
            return
        }
        let reads = opensOthers
        if case .voice = screen, asked != nil {
            // What was read inside the call is done with: the call's own screen is back.
            asked = nil
            self.reads = reads
            Task {
                await settle()
                await reload()
            }
            return
        }
        activate()
        if reads != self.reads {
            self.reads = reads
            draw()
        }
    }

    private var opensOthers: Bool {
        #if DEBUG
        if CarPlayPreview.on { return true }
        #endif
        return call?.opensOthers == true
    }

    /// Ends the call and takes the voice screen away; the microphone is released with the call.
    private func close() async {
        hangUp()
        await settle()
        await reload()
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
        talking = nil
        leaving?.cancel()
        card.end()
        asked = nil
        screen = nil
        wantsVoice = true
        reads = false
        #if DEBUG
        CarPlayPreview.playing?.cancel()
        #endif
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

    static var playing: Task<Void, Never>?

    static func play(_ row: CarPlayRow, then end: CarPlayScreen? = nil, _ show: @escaping (CarPlayScreen) -> Void) {
        playing?.cancel()
        let states: [CarPlayScreen] = switch row.target {
        case .waiting(_, _, .approval): [.ask(.connecting), .ask(.reading), .ask(.deciding), .ask(.approved)]
        case .waiting(_, _, .question): [.ask(.connecting), .ask(.reading), .ask(.asking), .ask(.answered)]
        case .berga, .bot: [.voice(.connecting), .voice(.listening), .voice(.working), .voice(.speaking), .voice(.listening)]
        }
        playing = Task {
            for state in states + (end.map { [$0] } ?? []) {
                guard !Task.isCancelled else { return }
                show(state)
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }
}
#endif
#endif
