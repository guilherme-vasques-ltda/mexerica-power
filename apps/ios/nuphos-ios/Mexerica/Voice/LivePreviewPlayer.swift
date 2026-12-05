import AVFoundation

/// Plays one voice sample from memory for the live call settings and hands the audio back to other apps
/// when it ends, fails or the screen closes.
@MainActor
final class LivePreviewPlayer: NSObject, AVAudioPlayerDelegate {
    private var player: AVAudioPlayer?
    private var continuation: CheckedContinuation<Bool, Never>?

    /// Plays `audio` to the end; false when it could not be decoded or was stopped.
    func play(_ audio: Data) async throws -> Bool {
        stop()
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .spokenAudio)
        try session.setActive(true)
        let player: AVAudioPlayer
        do {
            player = try AVAudioPlayer(data: audio)
        } catch {
            deactivate()
            throw error
        }
        player.delegate = self
        self.player = player
        let played = await withCheckedContinuation { continuation in
            self.continuation = continuation
            if !player.play() { finish(player, played: false) }
        }
        return played
    }

    func stop() {
        player?.stop()
        if let player { finish(player, played: false) } else { deactivate() }
    }

    private func finish(_ ended: AVAudioPlayer, played: Bool) {
        guard ended === player else { return }
        player = nil
        deactivate()
        continuation?.resume(returning: played)
        continuation = nil
    }

    private func deactivate() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.finish(player, played: flag) }
    }

    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        Task { @MainActor in self.finish(player, played: false) }
    }
}
