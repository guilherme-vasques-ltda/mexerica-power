// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import SwiftUI

/// Port of the desktop `Avatar`: the picture when there is one, otherwise
/// initials on the violet gradient.
struct AvatarView: View {
    let user: NuphosUser
    var size: CGFloat = 64

    var body: some View {
        if user.removed {
            MexericaRemovedAvatar(size: size)
        } else {
            face
        }
    }

    private var face: some View {
        Group {
            if let url = user.avatar {
                CachedAsyncImage(url: url, content: { $0.resizable().scaledToFill() }, placeholder: { fallback })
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

/// `AsyncImage` that keeps what it loaded: returning to the chat list drops no avatar back to
/// its initials, and it serves the pictures a list shows again and again: the
/// first frame of a row that scrolls back in already has its picture (#6513).
struct CachedAsyncImage<Content: View, Placeholder: View>: View {
    let url: URL?
    @ViewBuilder let content: (Image) -> Content
    @ViewBuilder let placeholder: () -> Placeholder

    /// Only wakes the view once a picture has arrived. What shows is always read from the cache
    /// by the current `url`, so a new `url` never keeps the picture of the last one.
    @State private var arrived: URL?

    var body: some View {
        Group {
            if let image = cached {
                content(image)
            } else {
                placeholder()
            }
        }
        .task(id: url) {
            guard let url, AvatarImageCache.shared.image(for: url) == nil else { return }
            if await AvatarImageCache.shared.load(url) != nil { arrived = url }
        }
    }

    private var cached: Image? {
        _ = arrived
        return url.flatMap { AvatarImageCache.shared.image(for: $0) }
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
