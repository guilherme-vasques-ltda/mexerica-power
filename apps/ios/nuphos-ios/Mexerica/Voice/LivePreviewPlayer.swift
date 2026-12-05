import AVFoundation

/// Plays one voice sample from memory for the live call settings and hands the audio back to other apps
/// when it ends, fails, is interrupted (a phone call) or the screen closes.
@MainActor
final class LivePreviewPlayer: NSObject, AVAudioPlayerDelegate {
    private var player: AVAudioPlayer?
    private var continuation: CheckedContinuation<Bool, Never>?
    /// Only a session this player turned on is turned off again.
    private var activated = false
    /// The sample playing now, so read aloud starting stops it and the two never share the audio session.
    private static weak var playing: LivePreviewPlayer?
    nonisolated(unsafe) private var interruptions: NSObjectProtocol?

    override init() {
        super.init()
        // An interruption may end playback without the delegate hearing of it: the sample ends there.
        interruptions = NotificationCenter.default.addObserver(forName: AVAudioSession.interruptionNotification, object: nil,
                                                               queue: .main) { [weak self] note in
            let began = (note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt) == AVAudioSession.InterruptionType.began.rawValue
            if began { Task { @MainActor in self?.stop() } }
        }
    }

    deinit {
        if let interruptions { NotificationCenter.default.removeObserver(interruptions) }
    }

    /// Stops the sample playing anywhere in the app, handing the audio session back first.
    static func stopPlaying() { playing?.stop() }

    /// Plays `audio` to the end; false when it could not be decoded, was interrupted or was stopped.
    /// A reply being read aloud stops first, so only one of them holds the audio session.
    func play(_ audio: Data) async throws -> Bool {
        stop()
        ReadAloud.shared.stop()
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .spokenAudio)
        try session.setActive(true)
        activated = true
        Self.playing = self
        let player: AVAudioPlayer
        do {
            player = try AVAudioPlayer(data: audio)
        } catch {
            deactivate()
            throw error
        }
        player.delegate = self
        self.player = player
        return await withCheckedContinuation { continuation in
            self.continuation = continuation
            if !player.play() { finish(player, played: false) }
        }
    }

    func stop() {
        if let player {
            player.stop()
            finish(player, played: false)
        } else {
            deactivate()
        }
    }

    /// Ends the current sample once: later callbacks from the same player find nothing to resume.
    private func finish(_ ended: AVAudioPlayer, played: Bool) {
        guard ended === player else { return }
        player = nil
        deactivate()
        let waiting = continuation
        continuation = nil
        waiting?.resume(returning: played)
    }

    private func deactivate() {
        if Self.playing === self { Self.playing = nil }
        guard activated else { return }
        activated = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.finish(player, played: flag) }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        Task { @MainActor in self.finish(player, played: false) }
    }
}
