import Foundation

nonisolated struct LiveCallInputFrames {
    private var pending = Data()

    mutating func append(_ pcm: Data, suppressingEcho: Bool) -> [Data] {
        if suppressingEcho {
            pending = Data(count: pending.count + pcm.count)
        } else {
            pending.append(pcm)
        }
        var frames: [Data] = []
        let size = LiveCallAppMessage.frameBytes
        while pending.count >= size {
            frames.append(Data(pending.prefix(size)))
            pending = Data(pending.dropFirst(size))
        }
        return frames
    }

    mutating func reset() { pending = Data() }
}
