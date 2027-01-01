// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import PhotosUI
import SwiftUI

/// A Bot's owner edits what Desktop's Edit Bot does: name, character, the tint
/// it sits on, and its instructions. Save sends only what changed. A photo is the
/// exception: like Desktop, it is uploaded and takes effect at once.
struct EditBotSheet: View {
    @State private var title: String
    @State private var avatar: String
    @State private var background: String
    let versions: InstructionVersionsServer?
    let onRestored: (String) -> Void
    /// What the server has: a restored version takes its place without Save.
    @State private var instructions: String
    let apiBase: URL
    let uploadPhoto: (Data) async throws -> String
    @State private var photoItem: PhotosPickerItem?
    @State private var uploading = false
    @State private var photoFailure: String?
    private var photoURL: URL? { BotAvatars.uploadedURL(face, apiBase: apiBase) }
    let save: (_ title: String?, _ face: (avatar: String, background: String)?, _ instructions: String?) async throws -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name: String
    @State private var face: String
    @State private var tint: String
    @State private var text: String
    @State private var saving = false
    @State private var failure: String?

    private let faces = BotAvatars.choices.map { $0.replacingOccurrences(of: ".svg", with: "") }
    private let tints = ["none"] + BotAvatars.backgrounds.keys.sorted { BotAvatars.backgroundHex($0) < BotAvatars.backgroundHex($1) }

    init(title: String, avatar: String, background: String?, instructions: String?,
         apiBase: URL,
         uploadPhoto: @escaping (Data) async throws -> String,
         versions: InstructionVersionsServer? = nil, onRestored: @escaping (String) -> Void = { _ in },
         save: @escaping (String?, (avatar: String, background: String)?, String?) async throws -> Void) {
        _title = State(initialValue: title)
        _avatar = State(initialValue: avatar)
        _background = State(initialValue: background ?? "none")
        self.versions = versions
        self.onRestored = onRestored
        _instructions = State(initialValue: instructions ?? "")
        self.apiBase = apiBase
        self.uploadPhoto = uploadPhoto
        self.save = save
        _name = State(initialValue: title)
        _face = State(initialValue: avatar)
        _tint = State(initialValue: background ?? "none")
        _text = State(initialValue: instructions ?? "")
    }

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    field("agent.name") {
                        TextField("agent.name", text: $name)
                            .accessibilityIdentifier("edit-bot-name")
                            .padding(.horizontal, 14)
                            .frame(height: 44)
                            .background(Theme.muted.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                    }
                    field("Photo changes are saved immediately.") {
                        ViewThatFits(in: .horizontal) {
                            HStack(spacing: 14) { photoPreview; photoAction }
                            VStack(alignment: .leading) { photoPreview; photoAction }
                        }
                    }
                    field("Character") {
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: 6), spacing: 10) {
                            ForEach(faces, id: \.self) { option in
                                Button { face = option } label: {
                                    Image(BotAvatars.asset(named: option) ?? "").resizable().scaledToFit()
                                        .padding(3)
                                        .background(Circle().fill(Theme.avatarBackground(tint)))
                                        .overlay(Circle().stroke(option == face ? Theme.heading : .clear, lineWidth: 2))
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel(option)
                                .accessibilityAddTraits(option == face ? .isSelected : [])
                            }
                        }
                    }
                    .disabled(uploading || saving)
                    if photoURL == nil {
                        field("Background") {
                            HStack(spacing: 10) {
                                ForEach(tints, id: \.self) { option in
                                    Button { tint = option } label: {
                                        Circle().fill(Theme.avatarBackground(option)).frame(width: 30, height: 30)
                                            .overlay(Circle().stroke(Theme.hairline, lineWidth: 1))
                                            .overlay(Circle().stroke(option == tint ? Theme.heading : .clear, lineWidth: 2).padding(-3))
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(option)
                                    .accessibilityAddTraits(option == tint ? .isSelected : [])
                                }
                            }
                        }
                    }
                    field("Instructions") {
                        TextEditor(text: $text)
                            .accessibilityIdentifier("edit-bot-instructions")
                            .scrollContentBackground(.hidden)
                            .frame(minHeight: 140)
                            .padding(8)
                            .background(Theme.muted.opacity(0.12), in: RoundedRectangle(cornerRadius: 12))
                            .overlay(alignment: .topLeading) {
                                if text.isEmpty {
                                    Text("Tell this Bot how to work…").foregroundStyle(Theme.muted)
                                        .padding(.horizontal, 13).padding(.vertical, 16).allowsHitTesting(false)
                                }
                            }
                        if let versions {
                            InstructionVersionsEntry(server: versions, unsaved: text != instructions) {
                                instructions = $0
                                text = $0
                                onRestored($0)
                            }
                        }
                    }
                }
                .padding(20)
            }
            .background(Theme.canvas)
            .navigationTitle("Edit Bot")
            .navigationBarTitleDisplayMode(.inline)
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                photoItem = nil
                Task { await upload { try? await item.loadTransferable(type: Data.self) } }
            }
            .interactiveDismissDisabled(uploading)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() }.disabled(uploading) }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { commit() }.disabled(trimmed.isEmpty || trimmed.count > 120 || saving || uploading)
                }
            }
            .alert("Could not save Bot", isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(failure ?? "")
            }
            .alert("Could not upload the file", isPresented: Binding(get: { photoFailure != nil }, set: { if !$0 { photoFailure = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(photoFailure ?? "")
            }
        }
        .presentationDetents([.large])
    }

    private func field<Content: View>(_ label: LocalizedStringKey, @ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label).font(.subheadline.weight(.medium)).foregroundStyle(Theme.muted)
            content()
        }
    }

    private var photoAction: some View {
        HStack {
            photoButton
                .buttonStyle(DesignSecondaryButtonStyle())
                .disabled(uploading || saving)
                .accessibilityIdentifier("edit-bot-photo")
            if uploading { ProgressView() }
        }
    }

    @ViewBuilder private var photoButton: some View {
        let title = Text(photoURL == nil ? LocalizedStringKey("Choose photo") : LocalizedStringKey("Change photo"))
        let picker = PhotosPicker(selection: $photoItem, matching: .images) { title }
        #if DEBUG
        if let photo = Self.previewPhoto {
            Button { Task { await upload { photo } } } label: { title }
        } else {
            picker
        }
        #else
        picker
        #endif
    }

    #if DEBUG
    /// UI tests can't drive the system photo library: in preview mode `NUPHOS_PREVIEW_PHOTO` makes this
    /// drawn picture the picked one, and it takes the same path as a real pick from there.
    private static var previewPhoto: Data? {
        guard PreviewIsolation.isActive, ProcessInfo.processInfo.environment["NUPHOS_PREVIEW_PHOTO"] != nil else { return nil }
        return UIGraphicsImageRenderer(size: CGSize(width: 512, height: 384)).pngData { context in
            UIColor.systemTeal.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 512, height: 384))
            UIColor.systemYellow.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 176, y: 70, width: 160, height: 160))
            UIColor.systemGreen.setFill()
            context.fill(CGRect(x: 0, y: 260, width: 512, height: 124))
        }
    }
    #endif

    /// The Bot's photo, or the face it wears while it has none.
    @ViewBuilder private var photoPreview: some View {
        if let url = photoURL {
            CachedAsyncImage(url: url) { image in
                image.resizable().scaledToFill().frame(width: 56, height: 56).clipShape(Circle())
                    .accessibilityElement()
                    .accessibilityIdentifier("edit-bot-photo-preview")
            } placeholder: {
                Circle().fill(Theme.muted.opacity(0.12)).frame(width: 56, height: 56)
            }
            .background(Circle().fill(Theme.avatarBackground(tint)))
        } else {
            Image(BotAvatars.asset(named: face) ?? "").resizable().scaledToFit()
                .padding(5).frame(width: 56, height: 56)
                .background(Circle().fill(Theme.avatarBackground(tint)))
        }
    }

    private func upload(_ picked: () async -> Data?) async {
        guard !uploading, !saving else { return }
        uploading = true
        defer { uploading = false }
        guard let data = await picked(),
              let image = ImageAttachment.avatar(from: data) else {
            photoFailure = String(localized: "This image could not be read.")
            return
        }
        do {
            let url = try await uploadPhoto(image)
            guard BotAvatars.uploadedURL(url, apiBase: apiBase) != nil else { throw NuphosAPI.Failure.invalidResponse }
            face = url
            avatar = url
        } catch {
            photoFailure = error.localizedDescription
        }
    }

    private func commit() {
        saving = true
        Task {
            do {
                try await save(
                    trimmed == title ? nil : trimmed,
                    // A photo was saved when it was uploaded; only a catalog face or its tint is left to send.
                    photoURL != nil || (face == avatar && tint == background) ? nil : (face, tint),
                    text == instructions ? nil : text
                )
                dismiss()
            } catch {
                failure = error.localizedDescription
            }
            saving = false
        }
    }
}
