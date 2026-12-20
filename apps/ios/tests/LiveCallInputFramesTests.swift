import Foundation

@main
enum LiveCallInputFramesTests {
    static func main() {
        var frames = LiveCallInputFrames()
        let size = LiveCallAppMessage.frameBytes
        let third = size / 3
        func pcm(_ byte: UInt8, _ count: Int) -> Data { Data(repeating: byte, count: count) }

        precondition(frames.append(pcm(1, third), suppressingEcho: false).isEmpty)
        let muted = frames.append(pcm(2, size), suppressingEcho: true)
        precondition(muted == [Data(count: size)])
        let stillMuted = frames.append(pcm(3, size - third), suppressingEcho: true)
        precondition(stillMuted == [Data(count: size)])
        precondition(frames.append(pcm(4, third), suppressingEcho: true).isEmpty)
        let resumed = frames.append(pcm(5, size - third), suppressingEcho: false)
        precondition(resumed == [Data(count: third) + pcm(5, size - third)])

        precondition(frames.append(pcm(6, third), suppressingEcho: false).isEmpty)
        frames.reset()
        precondition(frames.append(pcm(7, size), suppressingEcho: false) == [pcm(7, size)])

        print("Live call input frame tests passed")
    }
}
