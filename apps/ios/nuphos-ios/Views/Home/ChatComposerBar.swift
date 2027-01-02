// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

/// The composer. Collapsed it is a single capsule; once focused (or holding
/// text/attachments) it opens into rows: optional controls,
/// the input on its own line, attachment tiles, then `+` and send/stop.
struct ChatComposerBar<Controls: View>: View {
    @Binding var text: String
    var isStreaming = false
    var canSend = true
    var canStop = false
    var sendsDuringTurn = false
    /// The turn accepts steering, so what is typed mid-reply goes into it.
    var canSteer = false
    var allowsAttachments = true
    /// Existing conversations can keep photos when the composer leaves the screen.
    var photoDraftScope: DraftPhotos.Scope? = nil
    /// Where this text is kept, so a restart can say that the files beside it did not come back.
    var keptDraft: DraftPhotos.Scope? = nil
    /// Reads current submission rules after asynchronous image fitting.
    var maySendPreparedDraft: ((ComposerSubmission) -> Bool)? = nil
    /// An unsent message to take back into the draft, for editing.
    var editRequest: Binding<ComposerSubmission?> = .constant(nil)
    var nextPromptScope: String? = nil
    var nextPrompt: (() -> NextPromptOffer?)? = nil
    var dismissNextPrompt: ((NextPromptOffer) -> Bool)? = nil
    var nextPromptCapability: (() -> NextPromptCapability?)? = nil
    var setNextPromptGeneration: ((Bool) async throws -> Bool)? = nil
    /// Mexerica (MEP-1770): suggested replies in a Bot's private chat; nil offers none.
    var replies: ReplyChat? = nil
    /// What an `@` offers: the viewer's devices and other sessions; nil offers none.
    var mentions: MentionSource? = nil
    /// The team voice input transcribes for; nil hides the microphone.
    var voiceTeamId: String? = nil
    /// Mexerica (MEP-1981): the chat `/compact` compacts; nil is one still to start.
    var compactChat: String? = nil
    /// Who a message goes to, such as a chat's `#name`; nil asks Nuphos.
    var recipient: String? = nil
    /// Each change raises the keyboard, as choosing to reply does.
    var focusRequest = 0
    var onSend: (ComposerSubmission) -> Void
    var onStop: (() -> Void)? = nil
    /// Shown above the input while expanded (Credentials picker, permission mode).
    @ViewBuilder var controls: () -> Controls

    @Environment(AuthSession.self) private var auth
    @Environment(\.mexericaLiveCall) private var liveCall
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var heightClass
    @Environment(\.openURL) private var openURL
    @AppStorage(ComposerSendKeyMode.storageKey) private var sendKeyRaw = ComposerSendKeyMode.enterToSend.rawValue
    @FocusState private var focused: Bool
    /// From focus until the keyboard it raised has finished hiding, so the
    /// page lowers this composer along with its own keyboard.
    @State private var ownsKeyboard = false
    @State private var attachments: [ComposerAttachment] = []
    @State private var showPhotos = false
    @State private var showFiles = false
    /// Mexerica: the camera is open for one photo, or it was refused (MEP-1285).
    @State private var showCamera = false
    @State private var cameraRefused = false
    @State private var attachmentError: String?
    @State private var preparation: UUID?
    @State private var importingAttachments = 0
    @State private var confirmDiscard = false
    @State private var activeNextPromptScope: String?
    @State private var replyAsks = ReplyAsks()
    /// Counts sends; each one taps the phone once.
    @State private var sends = 0
    @State private var editorRevision = 0
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var dictation: VoiceDictation?
    @State private var transcription: Task<Void, Never>?
    @State private var dictationError: String?
    /// The take whose words did not arrive, kept on this iPhone only while its notice is open.
    @State private var failedTake: VoiceDictation?
    /// Mexerica: why the microphone did not open in a chat without a team (MEP-198).
    @State private var voiceNote: String?
    /// Mexerica: the sign-in and team the take started with; it is sent only there (MEP-198).
    @State private var dictationScope: DictationScope?
    /// The `@Title`s picked into the draft, and the links they are sent as.
    @State private var mentionLinks: [String: URL] = [:]
    @State private var mentionPeople: [ComposerMention] = []
    @State private var botPicks: [String: ChannelAgent.Mention] = [:]
    /// The field's height, animated toward the hidden text's.
    @State private var fieldHeight: CGFloat?
    #if canImport(UIKit)
    @State private var pasteHandler = ComposerPaste()
    #endif

    private var sendKeyMode: ComposerSendKeyMode { .read(sendKeyRaw) }
    private var sendsDuringCurrentTurn: Bool { sendsDuringTurn && !(canSteer && sendKeyMode.queuesInsteadOfSteering) }

    private var prompt: LocalizedStringKey {
        if isStreaming { return sendsDuringCurrentTurn ? "Send a message…" : "Queue a message…" }
        if let recipient { return "Message \(recipient)" }
        return "Ask Mexerica anything…"
    }

    private var hasText: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var photos: [DraftPhotos.Photo] { photoDraftScope.map { DraftPhotos.shared.photos(in: $0) } ?? [] }
    private var draftAttachments: [ComposerAttachment] {
        photos.compactMap { photo -> ComposerAttachment? in
            guard case .ready(let data) = photo.state else { return nil }
            return ComposerAttachment(id: photo.id, name: photo.name, kind: .image(data))
        } + attachments
    }
    private var hasPayload: Bool { hasText || !photos.isEmpty || !attachments.isEmpty }
    private var preparingSubmission: Bool { preparation != nil }
    private var importingPhotos: Bool { photos.contains { $0.state == .preparing } }
    private var incompletePhotos: Bool {
        photos.contains { photo in
            if case .ready = photo.state { return false }
            return true
        }
    }
    /// An input method has text it has not committed yet.
    private var composing: Bool {
        #if canImport(UIKit)
        pasteHandler.textView?.markedTextRange != nil
        #else
        false
        #endif
    }
    private var expanded: Bool { focused || hasPayload || importingAttachments > 0 || dictation != nil }
    private var canSubmitDraft: Bool {
        canSend && !preparingSubmission && importingAttachments == 0 && !incompletePhotos && hasPayload &&
            (allowsAttachments || (photos.isEmpty && attachments.isEmpty))
    }
    private var editorLines: Int { typeSize.isAccessibilitySize || heightClass == .compact ? 3 : 8 }
    private var composerAnimation: Animation? { reduceMotion ? nil : .easeOut(duration: 0.18) }
    private var hasControls: Bool { Controls.self != EmptyView.self }
    /// Resolve the query once for the list and its transition.
    private var mentionMatches: ([any MentionTarget], [CredentialCatalog.Item], [TeamMember]) {
        guard let mentions, let query = SessionMention.query(in: text), let people = mentions.people else { return ([], [], []) }
        let sessions = SessionMention.sessions(mentions.sessions ?? [], matching: query)
        let devices = mentions.devices.lazy.filter { SessionMention.matches($0.label, query) }.prefix(3)
        return (sessions, Array(devices), SessionMention.people(people, matching: query))
    }

    var body: some View {
        VStack(spacing: 0) {
            if nextPromptScope != nil {
                NextPromptBar(
                    offer: availableNextPrompt, capability: nextPromptCapability?(), idle: nextPromptIdle,
                    account: auth.user?.id, onAct: actOnNextPrompt, setGeneration: setNextPromptGeneration
                )
            }
            if let replies {
                ReplySuggestionsBar(chat: replies, editorIdle: takesSuggestion, offer: availableReply, asks: $replyAsks, onAct: actOnReply)
            }
            CompactNotice(chat: compactChat)
            HStack(alignment: .bottom, spacing: 8) {
                composerSurface
                #if os(iOS) && !NUPHOS_SHARE_EXTENSION
                // Keep the call beside the editor as it expands. Dictation
                // and an ongoing call already have their own controls.
                if let liveCall, dictation == nil, !LiveCallCenter.shared.active {
                    LiveCallComposerButton(entry: liveCall)
                        .padding(.bottom, 4)
                }
                #endif
            }
            .padding(.horizontal, 16)
            .padding(.bottom, focused ? 8 : 19)
        }
        .onChange(of: nextPromptScope, initial: true) { _, scope in activeNextPromptScope = scope }
        .onDisappear { activeNextPromptScope = nil }
        .onChange(of: DictationScope.current(auth, teamId: voiceTeamId)) { dictationScopeChanged() }
    }

    private var availableNextPrompt: NextPromptOffer? {
        guard nextPromptIdle, let scope = nextPromptScope, let offer = nextPrompt?(), offer.scope == scope else { return nil }
        return offer
    }

    private var availableReply: ReplyOffer? {
        guard let replies, takesSuggestion, let scope = replies.scope(for: auth) else { return nil }
        return replyAsks.offer(for: replies.newest, working: replies.working, scope: scope)
    }

    private var nextPromptIdle: Bool {
        guard let scope = nextPromptScope, activeNextPromptScope == scope else { return false }
        return takesSuggestion
    }

    private var takesSuggestion: Bool {
        NextPromptPreference.shared.shows(account: auth.user?.id) && NextPromptOffer.canInsert(
            draft: text, attachments: photos.count + attachments.count,
            blocked: !canSend || isStreaming || editRequest.wrappedValue != nil || preparingSubmission ||
                showPhotos || showFiles || showCamera || importingAttachments > 0 ||
                dictation != nil || transcription != nil || attachmentError != nil,
            composing: composing
        )
    }

    private func actOnNextPrompt(_ offer: NextPromptOffer, insert: Bool) -> Bool {
        guard availableNextPrompt == offer, dismissNextPrompt?(offer) == true else { return false }
        if insert { insertSuggestion(offer.text) }
        return true
    }

    private func actOnReply(_ expected: ReplyOffer, choice: String?) -> Bool {
        guard availableReply == expected else { return false }
        if let choice {
            guard expected.options.contains(choice) else { return false }
            insertSuggestion(choice)
        }
        replyAsks.dismiss(expected.messageId)
        return true
    }

    private func actOnSuggestion(insert: Bool) -> Bool {
        if let offer = availableNextPrompt { return actOnNextPrompt(offer, insert: insert) }
        guard let reply = availableReply else { return false }
        return actOnReply(reply, choice: insert ? reply.options.first : nil)
    }

    private func insertSuggestion(_ suggestion: String) {
        text = suggestion
        focused = true
        #if canImport(UIKit)
        // After replacing one typed space, the text view can leave the caret at offset 1.
        // Move it only while the editor still shows this exact draft.
        if let input = pasteHandler.textView, input.isFirstResponder {
            DispatchQueue.main.async { [weak input] in
                guard let input, input.isFirstResponder, input.markedTextRange == nil, input.text == suggestion else { return }
                input.selectedRange = NSRange(location: suggestion.utf16.count, length: 0)
            }
        }
        #endif
    }

    // Only the editor's own edits can accept a suggestion. A recovered draft,
    // a dictation or an attachment updates the original binding directly.
    private var editorText: Binding<String> {
        Binding(get: { text }, set: { changed in
            if changed != text { editorRevision += 1 }
            if NextPromptOffer.acceptsSpace(draft: text, edit: changed, focused: focused, composing: composing),
               actOnSuggestion(insert: true) { return }
            text = changed
        })
    }

    private var composerSurface: some View {
        let (sessions, devices, people) = mentionMatches
        // One TextField, always in the same place in the hierarchy: moving
        // it between branches re-creates it, which drops and re-acquires
        // focus in a loop.
        // Collapsed, the controls row is zero high; spacing around it would
        // stay, so a collapsed composer has none.
        return VStack(alignment: .leading, spacing: expanded ? 4 : 0) {
            // The controls own the sheets they present (agent setup, pickers).
            // A text field in one of those sheets takes focus from the
            // composer, so the row stays mounted while collapsed; removing it
            // would close the sheet the user is typing in.
            if hasControls {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) { controls() }
                        .padding(.horizontal, 12)
                }
                .frame(height: expanded ? nil : 0)
                .opacity(expanded ? 1 : 0)
                .allowsHitTesting(expanded)
                .accessibilityHidden(!expanded)
            }

            if expanded, !people.isEmpty || !sessions.isEmpty || !devices.isEmpty {
                mentionList(sessions: sessions, devices: devices, people: people)
                    .transition(.opacity)
            }

            HStack(spacing: 4) {
                // Keep the draft and keyboard in place while the recorder uses the row below.
                field
                    .padding(.vertical, expanded ? 4 : 8)
                    .disabled(transcription != nil)
                if !expanded {
                    micButton
                        .transition(.opacity)
                    if action == .stop {
                        primaryButton.transition(.opacity)
                    }
                }
            }
            .frame(minHeight: expanded ? nil : 44)
            .padding(.leading, expanded ? 16 : 52)
            .padding(.trailing, expanded ? 16 : 6)
            .padding(.vertical, expanded ? 0 : 4)

            if lostAttachments {
                Text("Only your text came back. Add your attachments again.")
                    .font(Theme.Text.caption).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 16)
                    .padding(.bottom, 4)
            }

            if expanded, !photos.isEmpty || !attachments.isEmpty {
                attachmentStrip
                    .transition(.opacity)
            }

            if let dictation {
                dictationBar(dictation)
                    .padding(.horizontal, 6)
                    .padding(.bottom, 4)
                    .transition(.opacity)
            } else if expanded {
                HStack(spacing: 4) {
                    Spacer(minLength: 44)
                    micButton
                    trailingButton
                }
                .padding(.horizontal, 6)
                .padding(.bottom, 4)
                .transition(.opacity)
            }
        }
        .padding(.top, expanded ? 8 : 0)
        // The glass answers a touch anywhere on it, so anywhere on it opens
        // the input; the buttons inside still take their own.
        .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        .onTapGesture { if dictation == nil { focused = true } }
        .gesture(pullDown)
        .accessibilityAction(.escape) {
            if actOnSuggestion(insert: false) { return }
            focused = false
        }
        .glass(interactive: true, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 24, style: .continuous)
                .strokeBorder(Theme.brandAccent.opacity(focused ? 0.9 : 0.62), lineWidth: focused ? 1.4 : 1)
                .allowsHitTesting(false)
        }
        // A menu can take focus away from the editor. Anchor it to the
        // surface so it stays mounted even when an empty editor folds.
        .overlay(alignment: .bottomLeading) {
            if dictation == nil {
                attachmentMenu
                    .padding(.leading, 6)
                    .padding(.bottom, 4)
            }
        }
        .onChange(of: [hasText, !photos.isEmpty || !attachments.isEmpty], noteAttachments)
        .animation(composerAnimation, value: expanded)
        .animation(composerAnimation, value: photos.map(\.id) + attachments.map(\.id))
        .animation(composerAnimation, value: isStreaming)
        .animation(composerAnimation, value: dictation == nil)
        .animation(composerAnimation, value: sessions.map(\.sessionId))
        // Listed as the composer appears and again on each focus, so a failed listing is retried
        // and new Bots and Tasks show up before the next `@`.
        .task(id: "\(mentions?.teamId ?? "")|\(focused)") {
            if focused || mentions?.sessions == nil || mentions?.people == nil { await mentions?.refresh() }
        }
        .onDisappear {
            cancelDictation()
            preparation = nil
        }
        .sensoryFeedback(.impact(weight: .light), trigger: sends)
        .onChange(of: focused) { _, focused in if focused { ownsKeyboard = true } }
        #if canImport(UIKit)
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidHideNotification)) { _ in ownsKeyboard = focused }
        #endif
        .preference(key: ComposerOwnsKeyboard.self, value: ownsKeyboard)
        // A drop is a paste: files and images attach, text joins the draft.
        .onDrop(of: [.item], isTargeted: nil) { providers in
            guard allowsAttachments else { return false }
            paste(providers)
            return true
        }
        .fileImporter(isPresented: $showFiles, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result {
                attachments.append(contentsOf: urls.compactMap { ComposerAttachment.load(fileURL: $0) })
            }
        }
        .alert("Couldn't send attachment", isPresented: Binding(get: { attachmentError != nil }, set: { if !$0 { attachmentError = nil } })) {
            Button("OK", role: .cancel) { attachmentError = nil }
        } message: {
            Text(attachmentError ?? "")
        }
        .confirmationDialog("Discard changes?", isPresented: $confirmDiscard, titleVisibility: .visible) {
            Button("Discard", role: .destructive, action: discardDraft)
        }
        .photosPicker(isPresented: $showPhotos, selection: Binding(get: { photoItems }, set: { items in
            guard items != photoItems else { return }
            photoItems = items
            importPhotos(items)
        }),
                      maxSelectionCount: 6, matching: .any(of: [.images, .videos]))
        #if os(iOS)
        .fullScreenCover(isPresented: $showCamera) {
            CameraCapture(onPhoto: { image in
                if let data = image.jpegData(compressionQuality: 1), let jpeg = ImageAttachment.jpeg(from: data) {
                    if let scope = photoDraftScope {
                        if DraftPhotos.shared.isCurrent(scope), !DraftPhotos.shared.keep(jpeg, name: "Photo", in: scope) {
                            attachmentError = draftPhotoLimit
                        }
                    } else {
                        attachments.append(ComposerAttachment(name: "Photo", kind: .image(jpeg)))
                    }
                } else {
                    attachmentError = String(localized: "Couldn’t prepare this photo or video. Try a different one or choose it from Files.")
                }
            }, onClose: { showCamera = false })
            .ignoresSafeArea()
        }
        .alert("Camera access is off", isPresented: $cameraRefused) {
            Button("Open Settings") {
                if let settings = URL(string: UIApplication.openSettingsURLString) { openURL(settings) }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("To take a photo here, allow the camera for Mexerica in Settings.")
        }
        #endif
        #if DEBUG
        .onAppear {
            let args = ProcessInfo.processInfo.arguments
            if args.contains("-focus-composer") { focused = true }
            if args.contains("-preview-attachments"), attachments.isEmpty { attachments = Self.previewAttachments() }
            // A video as Photos hands one over: a movie file named Video.<ext>.
            if let video = ProcessInfo.processInfo.environment["NUPHOS_PREVIEW_VIDEO"], attachments.isEmpty {
                attachments = [ComposerAttachment(name: "Video.mp4", kind: .file(URL(fileURLWithPath: video)))]
            }
            if args.contains("-open-photos") { showPhotos = true }
            if args.contains("-open-files") { showFiles = true }
        }
        #endif
    }

    #if DEBUG
    private static func previewAttachments() -> [ComposerAttachment] {
        var result: [ComposerAttachment] = []
        #if canImport(UIKit)
        let image = UIGraphicsImageRenderer(size: CGSize(width: 200, height: 200)).image { ctx in
            UIColor.systemTeal.setFill(); ctx.fill(CGRect(x: 0, y: 0, width: 200, height: 200))
            UIColor.white.setFill(); ctx.fill(CGRect(x: 50, y: 50, width: 100, height: 100))
        }
        if let jpeg = image.jpegData(compressionQuality: 0.8) { result.append(ComposerAttachment(name: "Photo", kind: .image(jpeg))) }
        #endif
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("deploy-notes.pdf")
        try? Data("x".utf8).write(to: url)
        result.append(ComposerAttachment(name: "deploy-notes.pdf", kind: .file(url)))
        return result
    }
    #endif

    // MARK: Pieces

    /// A pull down puts the keyboard away. The keyboard does its own
    /// animation, so nothing follows the finger.
    private var pullDown: some Gesture {
        DragGesture(minimumDistance: 12)
            .onChanged { value in
                if value.translation.height > abs(value.translation.width) { focused = false }
            }
    }

    /// Where UITextView puts its text: an 8 pt container inset and 5 pt line padding.
    private static var textInset: EdgeInsets { EdgeInsets(top: 8, leading: 5, bottom: 8, trailing: 5) }

    /// A text view, not a vertical text field: a text field ends editing on
    /// a hardware keyboard's Return, which also threw away what an input
    /// method had not committed yet (#2154). A text view leaves Return to the
    /// input method. Only the hidden text sizes it, a full line wide and one to
    /// eight lines tall (three in short windows or at accessibility sizes); the
    /// trailing space keeps an empty draft one line tall and counts a final
    /// line break as a line. The text view resizes in one frame whatever the
    /// transaction says, so the field takes the hidden text's height as state
    /// and animates it, and a paste or a cleared draft grows or shrinks the
    /// composer instead of jumping.
    private var field: some View {
        let suggestion = availableNextPrompt?.text ?? availableReply?.options.first
        return ZStack(alignment: .topLeading) {
            if text.isEmpty {
                (suggestion.map { Text(verbatim: $0) } ?? Text(prompt))
                    .lineLimit(expanded && suggestion != nil ? editorLines : 1)
                    .foregroundStyle(Theme.muted)
                    .padding(Self.textInset)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            TextEditor(text: editorText)
                .scrollContentBackground(.hidden)
                .focused($focused)
                .accessibilityLabel(Text(prompt))
                .onKeyPress(keys: [.tab, .rightArrow, .escape], phases: .down) { press in
                    guard press.modifiers.isEmpty, actOnSuggestion(insert: press.key != .escape) else { return .ignored }
                    return .handled
                }
                // The numeric keypad's Enter may arrive as its own key.
                .onKeyPress(keys: [.return, KeyEquivalent("\u{3}")], phases: .down) { press in
                    guard dictation == nil, transcription == nil,
                          ComposerReturn.on(press.modifiers, composing: composing, mode: sendKeyMode) == .send
                    else { return .ignored }
                    send(keepingFocus: true)
                    return .handled
                }
        }
        .frame(maxWidth: .infinity)
        // One line until the hidden text has been measured.
        .frame(height: fieldHeight ?? Self.textInset.top + Self.textInset.bottom + 22)
        .background(alignment: .top) {
            Text((expanded ? suggestion ?? text : text) + " ")
                .lineLimit(1...editorLines)
                .padding(Self.textInset)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .hidden()
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { height in
                    if fieldHeight == nil { fieldHeight = height }
                    else { withAnimation(composerAnimation) { fieldHeight = height } }
                }
        }
        // The text view's own inset, taken back so the text sits where the field's did.
        .padding(.horizontal, -Self.textInset.leading)
        .padding(.vertical, -Self.textInset.top)
        .font(.body)
        .foregroundStyle(Theme.heading)
        // The field keeps a drag for itself once there is a draft to
        // scroll or select in; empty, a pull down on it closes too.
        .simultaneousGesture(pullDown, isEnabled: !hasText)
        #if canImport(UIKit)
        .onReceive(NotificationCenter.default.publisher(for: UITextView.textDidBeginEditingNotification)) { note in
            guard let textView = note.object as? UITextView else { return }
            // Focus lands a moment later; it tells this field from others.
            // Checked once, a slow focus update left the field without the
            // handler, so an image paste did nothing.
            Task { @MainActor in
                for _ in 0..<10 {
                    if focused, textView.isFirstResponder { pasteHandler.attach(to: textView) { paste($0) }; return }
                    try? await Task.sleep(for: .milliseconds(50))
                }
            }
        }
        #endif
        .onChange(of: focusRequest) { focused = true }
        .onChange(of: editRequest.wrappedValue != nil, initial: true) { _, requested in
            guard requested, let submission = editRequest.wrappedValue else { return }
            text = [submission.text, text].filter { !$0.isEmpty }.joined(separator: "\n\n")
            mentionPeople.insert(contentsOf: submission.mentions, at: 0)
            botPicks.merge(submission.botMentions) { _, restored in restored }
            restoreAttachments(submission.attachments)
            editRequest.wrappedValue = nil
            focused = true
        }
        .alert("Voice input failed", isPresented: Binding(get: { dictationError != nil }, set: { if !$0 { dictationError = nil } })) {
            if failedTake != nil {
                Button("Try again", action: retryDictation)
                Button("Cancel", role: .cancel) {
                    dropFailedTake()
                    dictationError = nil
                }
            } else {
                Button("OK", role: .cancel) { dictationError = nil }
            }
        } message: {
            Text(dictationError ?? "")
        }
    }

    // MARK: Mentions

    private func mentionList(sessions: [any MentionTarget], devices: [CredentialCatalog.Item], people: [TeamMember]) -> some View {
        let options = VStack(alignment: .leading, spacing: 0) {
            ForEach(people) { person in
                let name = person.name.isEmpty ? person.email : person.name
                mentionRow(title: name, detail: name == person.email ? nil : person.email) {
                    mentionPeople = mentionedPeople + [ComposerMention(id: person.id, name: name)]
                    mentionLinks["@" + name] = nil
                    botPicks["@" + name] = nil
                    text = SessionMention.insert("@" + name, into: text)
                } icon: {
                    AvatarView(user: person.asUser, size: 20).accessibilityHidden(true)
                }
            }
            ForEach(devices) { device in
                mentionRow(title: device.label) {
                    text = SessionMention.insert("@" + device.label, into: text)
                    mentions?.pickDevice(device)
                } icon: {
                    LucideIcon(systemName: "laptopcomputer")
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(Theme.muted)
                }
            }
            ForEach(sessions, id: \.sessionId) { conversation in
                // A Bot wears its face, a Task its runtime mark, as everywhere else.
                if let bot = conversation as? ChannelAgent, bot.supportsMentions {
                    if bot.inactiveGuest != true { botRow(bot, reference: false) }
                    botRow(bot, reference: true)
                } else {
                    mentionRow(title: conversation.displayTitle) { pickMention(conversation) } icon: {
                        AgentAvatar(agentId: conversation.sessionId, runtime: conversation.agentRuntime, size: 20)
                    }
                }
            }
        }
        let limit: CGFloat = heightClass == .compact ? 88 : 176
        return ViewThatFits(in: .vertical) {
            options.fixedSize(horizontal: false, vertical: true)
            ScrollView { options }.frame(height: limit)
        }
        .frame(maxHeight: limit)
    }

    private func botRow(_ bot: ChannelAgent, reference: Bool) -> some View {
        let action = reference ? String(localized: "Cite") : String(localized: "Call")
        return mentionRow(title: action + " · " + bot.displayTitle + " · " + bot.mentionOwner) {
            let label = bot.mentionLabel(reference: reference, among: chatAgents)
            // The last pick of a name is what it means.
            mentionPeople.removeAll { "@" + $0.name == label }
            mentionLinks[label] = nil
            botPicks[label] = .init(id: bot.sessionId, mode: reference ? "reference" : "wake")
            text = SessionMention.insert(label, into: text)
        } icon: {
            AgentAvatar(agentId: bot.sessionId, runtime: bot.agentRuntime, size: 20)
        }
    }

    private func mentionRow<Icon: View>(title: String, detail: String? = nil, action: @escaping () -> Void,
                                        @ViewBuilder icon: () -> Icon) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                icon()
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.subheadline).foregroundStyle(Theme.heading).lineLimit(1)
                    if let detail, !detail.isEmpty {
                        Text(detail).font(.footnote).foregroundStyle(Theme.muted).lineLimit(1).truncationMode(.middle)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var chatAgents: [ChannelAgent] { mentions?.sessions?.compactMap { $0 as? ChannelAgent } ?? [] }

    private var mentionedPeople: [ComposerMention] {
        let labels = mentionLinks.keys.map { String($0.dropFirst()) }
        let calls = botPicks.keys.filter { $0.hasPrefix("@") }.map { String($0.dropFirst()) }
        return SessionMention.mentioned(in: text, picked: mentionPeople, others: labels + calls + chatAgents.map(\.mentionName))
    }

    private func pickMention(_ conversation: any MentionTarget) {
        guard let source = mentions else { return }
        let link = SessionMention.link(for: conversation, in: source)
        guard link != nil || source.chatAgentIds.contains(conversation.sessionId) else { return }
        let name = "@" + (conversation.title.isEmpty ? conversation.sessionId : conversation.title)
        // The chat's own agent goes as the name, dropping a link an earlier pick gave it.
        mentionPeople.removeAll { "@" + $0.name == name }
        mentionLinks[name] = link
        botPicks[name] = nil
        text = SessionMention.insert(name, into: text)
    }

    // MARK: Voice input

    /// iOS only: the macOS build has no microphone entitlement.
    @ViewBuilder private var micButton: some View {
        #if os(iOS)
        if !VoiceOffer.shared.cannotDictate(for: auth.token), voiceTeamId != nil || VoiceToText.personalShown(auth) {
            Button(action: startDictation) {
                LucideIcon("mic")
                    .font(.system(size: 17, weight: .medium))
                    .frame(width: 44, height: 44)
                    .foregroundStyle(Theme.body)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .hoverEffect()
            // A live call holds the microphone.
            .disabled(preparingSubmission || importingAttachments > 0 || importingPhotos || LiveCallCenter.shared.active)
            .accessibilityLabel("Voice input")
            .mexericaVoiceNote($voiceNote)
        }
        #endif
    }

    /// Cancel discards only the recording. The mic adds its words to the draft;
    /// only the arrow asks to send them.
    private func dictationBar(_ dictation: VoiceDictation) -> some View {
        HStack(spacing: 4) {
            Button(action: cancelDictation) {
                LucideIcon("x", size: 16)
                    .foregroundStyle(Theme.muted)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Cancel voice input")

            if dictation.phase == .transcribing {
                ProgressView().controlSize(.small).tint(Theme.brandAccent)
                Text("Transcribing…")
                    .font(.subheadline)
                    .foregroundStyle(Theme.muted)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                DictationMeter(dictation: dictation)
                Button { finishDictation(thenSend: false) } label: {
                    LucideIcon("mic", size: 17)
                        .foregroundStyle(Theme.brandAccent)
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .disabled(dictation.phase != .recording)
                .accessibilityLabel("Finish voice input")

                // This iPhone's words join the draft first, to be read before they are sent.
                if !VoiceOffer.shared.onlyDevice(for: auth.token) {
                    Button { finishDictation(thenSend: true) } label: {
                        LucideIcon("arrow-up", size: 18)
                            .foregroundStyle(Theme.textInverse)
                            .frame(width: 34, height: 34)
                            .background(Theme.actionPrimary, in: Circle())
                            .frame(width: 44, height: 44)
                            .contentShape(Rectangle())
                    }
                    .disabled(dictation.phase != .recording || !canSend || incompletePhotos)
                    .accessibilityLabel("Send voice input")
                }
            }
        }
        .buttonStyle(.plain)
    }

    private func startDictation() {
        guard dictation == nil else { return }
        if voiceTeamId == nil, let held = VoiceToText.personalHold(auth) { voiceNote = held; return }
        dictationScope = .current(auth, teamId: voiceTeamId)
        dropFailedTake()
        let take = VoiceDictation()
        dictation = take
        Task {
            do {
                try await take.start()
                // Cancelled while the permission prompt was up.
                guard dictation === take else { take.cancel(); return }
                focused = true
            } catch {
                take.cancel()
                if dictation === take { dictation = nil }
                dictationError = error.localizedDescription
            }
        }
    }

    /// Sends the kept recording again. The words only join the draft: nothing is sent by itself.
    private func retryDictation() {
        guard let take = failedTake else { return }
        failedTake = nil
        dictationError = nil
        dictation = take
        finishDictation(thenSend: false, again: true)
    }

    private func dropFailedTake() {
        failedTake?.discard()
        failedTake = nil
    }

    /// The account or the team changed with a take on its way, or kept for another try: its words land nowhere and the
    /// recording is deleted. One still recording is checked when it finishes.
    private func dictationScopeChanged() {
        guard failedTake != nil || dictation?.phase == .transcribing else { return }
        cancelDictation()
        dictationError = VoiceToText.discardedTake
    }

    private func finishDictation(thenSend: Bool, again: Bool = false) {
        guard let take = dictation, transcription == nil else { return }
        let asked = ContinuousClock.now
        guard let scope = DictationScope.finish(started: dictationScope, now: .current(auth, teamId: voiceTeamId)) else {
            dictationError = VoiceToText.discardedTake
            return cancelDictation()
        }
        transcription = Task {
            do {
                // A voice offer that could not be read while offline is read now, or no other try would work.
                if again, VoiceOffer.shared.readAt(for: scope.token) == nil {
                    await VoiceOffer.shared.refresh(token: scope.token, consent: auth.aiConsentAccepted)
                }
                let words = try await take.finish(token: scope.token, teamId: scope.teamId, consent: auth.aiConsentAccepted)
                if !Task.isCancelled, let note = VoiceReserveStore.shared.takeDictationNote(token: scope.token) { voiceNote = note }
                if !Task.isCancelled, !words.isEmpty {
                    text = text.isEmpty || text.last?.isWhitespace == true ? text + words : text + " " + words
                    // The offer may have arrived after the arrow was tapped.
                    if thenSend, !VoiceOffer.shared.onlyDevice(for: scope.token) { send() }
                }
            } catch {
                // The notice just tapped may still be closing; another one asked for now might not show.
                if again { try? await Task.sleep(until: asked + .milliseconds(600), clock: .continuous) }
                if !Task.isCancelled {
                    if take.canRetry { failedTake = take }
                    dictationError = error.localizedDescription
                }
            }
            if dictation === take {
                dictation = nil
                // The take is over: Return sends again and the suggestions come back.
                transcription = nil
            }
        }
    }

    private func cancelDictation() {
        transcription?.cancel()
        transcription = nil
        dictation?.cancel()
        dictation = nil
        dropFailedTake()
    }

    private var lostAttachments: Bool {
        guard let place = keptDraft, photos.isEmpty, attachments.isEmpty else { return false }
        return ComposerDrafts.lostAttachments(team: place.team, session: place.conversation, identity: place.identity)
    }

    /// Runs when the files or the text appear or go; the text is written first by its own binding.
    private func noteAttachments(_: [Bool], now: [Bool]) {
        guard let place = keptDraft, DraftPhotos.shared.isCurrent(place) else { return }
        ComposerDrafts.note(attached: now[1], team: place.team, session: place.conversation, identity: place.identity)
    }

    private var attachmentStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                if let scope = photoDraftScope {
                    ForEach(photos) { photo in
                        DraftPhotoTile(photo: photo, retry: {
                            DraftPhotos.shared.retry(photo.id, in: scope)
                        }, remove: {
                            DraftPhotos.shared.remove(photo.id, in: scope)
                        })
                    }
                }
                ForEach(attachments) { attachment in
                    AttachmentTile(attachment: attachment) {
                        attachments.removeAll { $0.id == attachment.id }
                    }
                }
            }
            .padding(.horizontal, 12)
        }
        .disabled(preparingSubmission)
    }

    private var attachmentMenu: some View {
        Menu {
            Group {
                #if os(iOS)
                Button { Task { await openCamera() } } label: { Label("Take photo", image: "lucide-camera") }
                #endif
                Button {
                    photoItems = []
                    showPhotos = true
                } label: { Label("Photos", image: "lucide-image") }
                Button { showFiles = true } label: { Label("Files", image: "lucide-paperclip") }
            }
            .disabled(!allowsAttachments)
            #if canImport(UIKit)
            Button { paste(UIPasteboard.general.itemProviders) } label: { Label("Paste", image: "lucide-clipboard-list") }
            #endif
            if photoDraftScope != nil, hasPayload {
                Button(role: .destructive) { confirmDiscard = true } label: {
                    Label("Discard draft", image: "lucide-trash-2")
                }
            }
        } label: {
            ZStack {
                if importingAttachments > 0 || importingPhotos {
                    ProgressView().controlSize(.small)
                } else {
                    LucideIcon("plus", size: 20)
                }
            }
            .foregroundStyle(Theme.body)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(importingAttachments > 0 || preparingSubmission)
        .accessibilityLabel("Attachment")
        .accessibilityIdentifier("composer.attach")
    }

    private var draftPhotoLimit: String {
        String(localized: "Draft photo limit reached. Remove a photo and try again.")
    }

    private func importPhotos(_ items: [PhotosPickerItem]) {
        var localItems = items
        if let scope = photoDraftScope {
            guard DraftPhotos.shared.isCurrent(scope) else { return }
            let loaders: [DraftPhotos.Loader] = items.filter { !ComposerAttachment.isMovie($0) }.map { item in
                { await ComposerAttachment.loadPhoto(item) }
            }
            if !DraftPhotos.shared.importPhotos(loaders, in: scope) { attachmentError = draftPhotoLimit }
            localItems = items.filter(ComposerAttachment.isMovie)
        }
        guard !localItems.isEmpty else { return }
        importingAttachments += 1
        Task {
            defer { importingAttachments -= 1 }
            for item in localItems {
                if let attachment = await ComposerAttachment.load(item) { attachments.append(attachment) }
                else { attachmentError = String(localized: "Couldn’t prepare this photo or video. Try a different one or choose it from Files.") }
            }
        }
    }

    private func restoreAttachments(_ recovered: [ComposerAttachment]) {
        let current = Set(draftAttachments.map(\.id))
        let local = recovered.filter { attachment in
            guard !current.contains(attachment.id) else { return false }
            if let scope = photoDraftScope, case .image(let data) = attachment.kind {
                return !DraftPhotos.shared.keep(data, name: attachment.name, id: attachment.id, in: scope)
            }
            return true
        }
        attachments.insert(contentsOf: local, at: 0)
    }

    private func discardDraft() {
        preparation = nil
        if let scope = photoDraftScope { DraftPhotos.shared.discard(scope) }
        text = ""
        photoItems = []
        attachments = []
        mentionLinks = [:]
        botPicks = [:]
        mentionPeople = []
    }

    #if os(iOS)
    /// Asks for the camera the first time; a refusal points to Settings.
    private func openCamera() async {
        switch await CameraCapture.access() {
        case .granted: showCamera = true
        case .denied: cameraRefused = true
        case .unavailable: attachmentError = String(localized: "This device has no camera. Choose a photo from Photos instead.")
        }
    }
    #endif

    /// Copied files and images become attachments; copied text, which has
    /// no name, goes into the draft as if it were pasted there.
    private func paste(_ providers: [NSItemProvider]) {
        importingAttachments += 1
        Task {
            defer { importingAttachments -= 1 }
            for provider in providers {
                if PastedFile.isText(provider),
                   let string = await withCheckedContinuation({ continuation in
                       _ = provider.loadTransferable(type: String.self) { continuation.resume(returning: try? $0.get()) }
                   }) {
                    text += string
                } else if !allowsAttachments {
                    attachmentError = String(localized: "Send attachments after this turn; it takes text now.")
                } else if let attachment = await ComposerAttachment.load(pasted: provider) {
                    attachments.append(attachment)
                } else {
                    attachmentError = String(localized: "Couldn’t paste this item. Try choosing it from Files.")
                }
            }
        }
    }

    /// A running turn with nothing typed: the button stops it. What is typed
    /// goes into that turn where the runtime takes it, otherwise into the
    /// queue, and a stop button stays beside it as on Desktop.
    private var action: ComposerAction {
        .current(
            isStreaming: isStreaming,
            hasPayload: hasPayload,
            canSteer: canSteer && canSend && !sendKeyMode.queuesInsteadOfSteering,
            sendsDuringTurn: sendsDuringCurrentTurn,
            canStop: canStop && onStop != nil
        )
    }

    private var trailingButton: some View {
        HStack(spacing: 6) {
            if action != .stop, isStreaming, canStop, let onStop {
                Button(action: onStop) {
                    LucideIcon(systemName: ComposerAction.stop.systemImage)
                        .font(Theme.Text.secondary.weight(.bold))
                        .frame(width: 34, height: 34)
                        .foregroundStyle(Theme.heading)
                        .background(Theme.sunken, in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(ComposerAction.stop.accessibilityLabel)
            }
            primaryButton
        }
    }

    private var primaryButton: some View {
        let action = action
        let enabled = action == .stop || canSubmitDraft
        return Button {
            if action == .stop { onStop?() } else { send() }
        } label: {
            LucideIcon(systemName: action.systemImage)
                .font(Theme.Text.secondary.weight(.bold))
                .frame(width: 34, height: 34)
                .foregroundStyle(enabled ? Theme.textInverse : Theme.muted)
                .background(enabled ? Theme.actionPrimary : Theme.sunken, in: Circle())
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        #if os(iOS)
        .hoverEffect()
        #endif
        .contentTransition(reduceMotion ? .identity : .symbolEffect(.replace))
        .disabled(!enabled)
        .accessibilityLabel(action.accessibilityLabel)
    }

    /// Mexerica (MEP-1981): `/compact` runs here and never reaches the chat.
    private func compact(_ command: CompactCommand, keepingFocus: Bool) {
        let token = auth.token ?? "", team = voiceTeamId ?? "", chat = compactChat ?? ""
        guard Compactor.shared.run(command, chat: compactChat, ask: { renew in
            try await CompactAPI.run(token: token, teamId: team, sessionId: chat, renew: renew)
        }) else { return }
        text = ""
        focused = keepingFocus
    }

    private func send(keepingFocus: Bool = false) {
        guard canSubmitDraft else { return }
        let attachmentsToSend = draftAttachments
        if let command = CompactCommand.read(text, files: attachmentsToSend.count) { return compact(command, keepingFocus: keepingFocus) }
        let originalText = text
        let originalRevision = editorRevision
        let photoIDs = photos.map(\.id)
        let agents = chatAgents
        let linked = mentionLinks.keys.map { String($0.dropFirst()) }
        // An agent's longer name is never read as a shorter linked title.
        let names = mentionPeople + agents.map { ComposerMention(id: $0.sessionId, name: $0.mentionName) }
        let draft = ComposerSubmission(text: SessionMention.expand(originalText, links: mentionLinks, picked: names).trimmingCharacters(in: .whitespacesAndNewlines),
            attachments: attachmentsToSend, queueOnly: sendKeyMode.queuesInsteadOfSteering,
            botMentions: ChannelAgent.mentions(in: originalText, agents: agents, picks: botPicks, taken: mentionPeople.map(\.name) + linked), mentions: mentionedPeople)
        let request = UUID()
        preparation = request
        Task {
            defer { if preparation == request { preparation = nil } }
            do {
                let submission = try await Task.detached(priority: .userInitiated) {
                    var submission = draft
                    let imageIndices = draft.attachments.indices.filter { draft.attachments[$0].isImage }
                    let images = imageIndices.compactMap { index -> Data? in
                        if case .image(let data) = draft.attachments[index].kind { return data }
                        return nil
                    }
                    let fitted = try ChatPayload.fitImages(images) { candidate in
                        var parts: [ChatPart] = [.text(.init(text: draft.text, state: .done))]
                        parts += zip(imageIndices, candidate).map { index, data in
                            .file(.init(mediaType: "image/jpeg", filename: draft.attachments[index].name,
                                        url: "data:image/jpeg;base64," + data.base64EncodedString()))
                        }
                        return try ChatMessage.wireEncoder.encode(ChatMessage(role: .user, parts: parts).forWire)
                    }
                    for (index, data) in zip(imageIndices, fitted) {
                        submission.attachments[index].kind = .image(data)
                    }
                    return submission
                }.value
                guard preparation == request,
                      maySendPreparedDraft?(submission) ?? (canSend && (allowsAttachments || submission.attachments.isEmpty)) else { return }
                if let scope = photoDraftScope, !DraftPhotos.shared.consume(photoIDs, in: scope) { return }
                if text == originalText, editorRevision == originalRevision {
                    text = ""
                    mentionLinks = [:]
                    botPicks = [:]
                    mentionPeople = []
                }
                attachments.removeAll { attachment in draft.attachments.contains { $0.id == attachment.id } }
                focused = keepingFocus
                sends += 1
                onSend(submission)
            } catch {
                if preparation == request { attachmentError = error.localizedDescription }
            }
        }
    }
}

/// Whether a composer raised the keyboard that is on screen.
struct ComposerOwnsKeyboard: PreferenceKey {
    static let defaultValue = false
    static func reduce(value: inout Bool, nextValue: () -> Bool) { value = value || nextValue() }
}

extension ChatComposerBar where Controls == EmptyView {
    /// A composer with no control row.
    init(text: Binding<String>, isStreaming: Bool = false, canSteer: Bool = false, onSend: @escaping (ComposerSubmission) -> Void, onStop: (() -> Void)? = nil) {
        self.init(text: text, isStreaming: isStreaming, canSteer: canSteer, onSend: onSend, onStop: onStop, controls: { EmptyView() })
    }
}

/// Level updates redraw only the meter, leaving the draft and its text selection alone.
private struct DictationMeter: View {
    let dictation: VoiceDictation
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 0)) : AnyLayout(HStackLayout(spacing: 6))
        layout {
            SpeechWaveform(levels: reduceMotion ? [] : dictation.levels)
                .frame(height: 24)
            if dictation.phase == .recording {
                Text(dictation.startedAt, style: .timer)
                    .font(.subheadline.monospacedDigit())
                    .foregroundStyle(Theme.muted)
                    .fixedSize()
            }
        }
    }
}

/// A small pill control for the composer's top row.
struct ComposerChip: View {
    var systemImage: String? = nil
    /// A service whose icon shows instead of a symbol.
    var logo: String? = nil
    let title: String
    var isActive = false
    var showsChevron = true

    var body: some View {
        HStack(spacing: 5) {
            if let logo {
                BrandLogo(name: logo, size: 16)
            } else if let systemImage {
                LucideIcon(systemName: systemImage).font(.system(size: 11, weight: .semibold))
            }
            Text(title).font(Theme.Text.caption.weight(.medium)).lineLimit(1)
            if showsChevron {
                LucideIcon("chevron-down", size: 12).foregroundStyle(Theme.muted)
            }
        }
        .foregroundStyle(isActive ? Theme.heading : Theme.body)
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .background(Theme.bubble.opacity(isActive ? 1 : 0.7), in: Capsule())
        .frame(minHeight: 44)
        .contentShape(Rectangle())
    }
}

/// The icon of the AI or service `name` stands for, sized like an inline symbol: the brand's own, unaltered,
/// else ours for its kind (`ServiceMarks`). Without a name it holds the same space empty, never a guess.
struct BrandLogo: View {
    let name: String?
    var size: CGFloat = 16

    var body: some View {
        Group {
            if let name {
                if let icon = ServiceMarks.brandIcon(name) {
                    Image(icon).resizable().interpolation(.high).scaledToFit()
                } else {
                    ServiceMark(kind: ServiceMarks.known(name) ?? .plugin, size: size)
                }
            } else {
                Color.clear
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}

#Preview {
    @Previewable @State var text = ""
    ZStack(alignment: .bottom) {
        Theme.canvas.ignoresSafeArea()
        ChatComposerBar(text: $text, onSend: { _ in }) {
            ComposerChip(systemImage: "person.badge.key", title: "Credentials")
            ComposerChip(title: "Auto Mode")
        }
    }
    .environment(AuthSession())
}

#if canImport(UIKit)
/// SwiftUI's text field takes only text, so a pasted screenshot was dropped.
/// Allowed to edit attributes, its text view accepts images and files too;
/// those become attachments, as with the Paste button, and text stays plain.
final class ComposerPaste: NSObject, UITextPasteDelegate {
    private var onAttach: ([NSItemProvider]) -> Void = { _ in }
    private(set) weak var textView: UITextView?

    func attach(to textView: UITextView, onAttach: @escaping ([NSItemProvider]) -> Void) {
        self.onAttach = onAttach
        self.textView = textView
        textView.allowsEditingTextAttributes = true
        textView.pasteDelegate = self
        #if DEBUG
        // UI tests: uncommitted input method text, as Zhuyin leaves ㄋㄧˇ
        // before a candidate is chosen.
        if CommandLine.arguments.contains("-preview-marked-text"), textView.text.isEmpty {
            textView.setMarkedText("ㄋㄧˇ", selectedRange: NSRange(location: 3, length: 0))
        }
        #endif
    }

    func textPasteConfigurationSupporting(_ textPasteConfigurationSupporting: any UITextPasteConfigurationSupporting,
                                          transform item: any UITextPasteItem) {
        let provider = item.itemProvider
        guard PastedFile.isText(provider) else {
            onAttach([provider])
            return item.setNoResult()
        }
        _ = provider.loadObject(ofClass: NSString.self) { string, _ in
            DispatchQueue.main.async {
                if let string = string as? String { item.setResult(string: string) } else { item.setNoResult() }
            }
        }
    }
}
#endif
