import SwiftUI

struct DraftPhotoTile: View {
    let photo: DraftPhotos.Photo
    let retry: () -> Void
    let remove: () -> Void

    var body: some View {
        switch photo.state {
        case .ready(let data):
            AttachmentTile(attachment: ComposerAttachment(id: photo.id, name: photo.name, kind: .image(data)), onRemove: remove)
        case .preparing:
            statusTile {
                ProgressView().controlSize(.small).tint(Theme.brandAccent)
                Text("Preparing photo…").font(Theme.Text.caption).foregroundStyle(Theme.muted)
            }
        case .unreadable, .tooLarge:
            statusTile {
                (photo.state == .unreadable ? Text("Couldn’t prepare this photo.") : Text("This photo is too large to keep in the draft."))
                    .font(Theme.Text.caption).foregroundStyle(Theme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Try again", action: retry)
                    .font(Theme.Text.caption.weight(.semibold))
                    .foregroundStyle(Theme.link)
                    .frame(minHeight: 44)
            }
        }
    }

    private func statusTile<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        HStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 2, content: content)
                .frame(maxWidth: 192, alignment: .leading)
            Button(action: remove) {
                LucideIcon("x", size: 16)
                    .foregroundStyle(Theme.muted)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Remove photo")
        }
        .padding(.leading, 8)
        .frame(minHeight: 64)
        .background(Theme.bubble, in: RoundedRectangle(cornerRadius: 12))
        .buttonStyle(.plain)
    }
}
