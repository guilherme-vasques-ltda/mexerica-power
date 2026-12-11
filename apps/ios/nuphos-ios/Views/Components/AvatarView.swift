// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Port of the desktop `Avatar`: the picture when there is one, otherwise
/// initials on the violet gradient.
struct AvatarView: View {
    let user: NuphosUser
    var size: CGFloat = 64

    var body: some View {
        Group {
            if let url = user.avatar {
                CachedAvatarImage(url: url, placeholder: { fallback })
            } else {
                fallback
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(Theme.hairline, lineWidth: 1))
        .accessibilityLabel(user.displayName)
    }


    /// Desktop's ten gradients (`avatarPalette.ts`), picked by FNV-1a over the name.
    static func gradient(for name: String) -> [Color] {
        let pairs: [(UInt32, UInt32)] = [
            (0x8E2DE2, 0x4A00E0), (0x614385, 0x516395), (0x0575E6, 0x021B79),
            (0x136A8A, 0x267871), (0x093028, 0x237A57), (0x414D0B, 0x727A17),
            (0xED213A, 0x93291E), (0xCB356B, 0xBD3F32), (0xAA076B, 0x61045F),
            (0xAD5389, 0x3C1053),
        ]
        var hash: UInt32 = 0x811c9dc5
        for scalar in name.trimmingCharacters(in: .whitespaces).unicodeScalars {
            hash ^= scalar.value
            hash = hash &* 0x01000193
        }
        let pair = pairs[Int(hash % UInt32(pairs.count))]
        return [Color(hex: pair.0), Color(hex: pair.1)]
    }

    private var fallback: some View {
        ZStack {
            LinearGradient(
                colors: Self.gradient(for: user.displayName),
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            Text(user.initials)
                .font(.system(size: size * 0.36, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
        }
    }
}

/// `AsyncImage` starts every appearance from nothing, so returning to the
/// chat list drops every avatar back to its initials until the pictures
/// download again. Decoded images are kept in memory and read back
/// synchronously, so an avatar seen once renders on the first frame.
private struct CachedAvatarImage<Placeholder: View>: View {
    let url: URL
    @ViewBuilder let placeholder: () -> Placeholder

    @State private var image: Image?

    var body: some View {
        Group {
            if let image = image ?? AvatarImageCache.shared.image(for: url) {
                image.resizable().scaledToFill()
            } else {
                placeholder()
            }
        }
        .task(id: url) {
            guard AvatarImageCache.shared.image(for: url) == nil else { return }
            image = await AvatarImageCache.shared.load(url)
        }
    }
}

/// Small in-memory cache. Avatars are few, tiny, and re-shown constantly;
/// `URLCache` alone still costs a decode and a frame of placeholder.
@MainActor
final class AvatarImageCache {
    static let shared = AvatarImageCache()

    private var images: [URL: Image] = [:]
    private var inFlight: [URL: Task<Image?, Never>] = [:]

    func image(for url: URL) -> Image? { images[url] }

    func load(_ url: URL) async -> Image? {
        if let image = images[url] { return image }
        if let task = inFlight[url] { return await task.value }
        let task = Task<Image?, Never> {
            guard let data = try? await OriginHostGuard.data(from: url),
                  let platformImage = UIImage(data: data) else { return nil }
            return Image(uiImage: platformImage)
        }
        inFlight[url] = task
        let image = await task.value
        inFlight[url] = nil
        if let image { images[url] = image }
        return image
    }
}

#Preview {
    HStack(spacing: 16) {
        AvatarView(user: .preview)
        AvatarView(user: .preview, size: 40)
    }
    .padding()
    .background(Theme.canvas)
}
