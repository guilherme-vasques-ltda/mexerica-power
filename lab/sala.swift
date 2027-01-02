// The room: what comes out of the speaker device leaks into the microphone device, with echoes, and
// the person's files are played only into the microphone. stdin: "eco 0.5", "play /f.aiff 1.0".
import AVFoundation
import CoreAudio
func device(_ name: String) -> AudioDeviceID {
    var a = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyDevices, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
    var size: UInt32 = 0; AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size)
    var ids = [AudioDeviceID](repeating: 0, count: Int(size) / 4); AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &size, &ids)
    for id in ids {
        var n = AudioObjectPropertyAddress(mSelector: kAudioObjectPropertyName, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0)
        var s: Unmanaged<CFString>?; var z = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
        if AudioObjectGetPropertyData(id, &n, 0, nil, &z, &s) == 0, let s, (s.takeRetainedValue() as String) == name { return id }
    }
    fatalError("no device " + name)
}
func use(_ unit: AudioUnit, _ id: AudioDeviceID) { var d = id; let e = AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &d, 4); print("device", id, e) }
let size = 1 << 18
let ring = UnsafeMutablePointer<Float>.allocate(capacity: size); ring.initialize(repeating: 0, count: size)
var w = 0, r = -1
var leak: Float = 0.5
let lock = UnsafeMutablePointer<os_unfair_lock>.allocate(capacity: 1); lock.initialize(to: os_unfair_lock())
var jumps = 0, far = 0, holes = 0, w0 = 0, t0 = 0.0
let mic = AVAudioEngine(), player = AVAudioPlayerNode()
var proc: AudioDeviceIOProcID?
let speaker = device("Falante 2ch")
let made = AudioDeviceCreateIOProcIDWithBlock(&proc, speaker, nil) { _, list, when, _, _ in
    let b = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: list)); guard b.count > 0, let p = b[0].mData?.assumingMemoryBound(to: Float.self) else { return }
    let step = Int(b[0].mNumberChannels), n = Int(b[0].mDataByteSize) / 4 / step
    for i in 0..<n { ring[(w + i) & (size - 1)] = p[i * step] }
    os_unfair_lock_lock(lock); (w0, t0) = (w, AVAudioTime.seconds(forHostTime: when.pointee.mHostTime)); w += n; os_unfair_lock_unlock(lock)
}
print("ouvindo o falante", made, AudioDeviceStart(speaker, proc))
use(mic.outputNode.audioUnit!, device("BlackHole 2ch"))
let mono = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
// Direct sound and four early echoes of a desk and a wall, in samples and gain.
let taps: [(Int, Float)] = [(0, 1), (173, 0.5), (431, 0.35), (1103, 0.25), (2311, 0.15)]
let source = AVAudioSourceNode(format: mono) { _, when, n, list in
    let p = UnsafeMutableAudioBufferListPointer(list)[0].mData!.assumingMemoryBound(to: Float.self)
    os_unfair_lock_lock(lock); let goal = w0 + Int((AVAudioTime.seconds(forHostTime: when.pointee.mHostTime) - t0) * 48000) - 4800; os_unfair_lock_unlock(lock)
    far = abs(goal - r) > 480 ? far + 1 : 0
    if r < 0 || far > 5 { if r >= 0 { jumps += 1 }; r = max(0, goal); far = 0 }
    for i in 0..<Int(n) {
        if r >= w { p[i] = 0; holes += 1; continue }
        var s: Float = 0; for (d, g) in taps where r - d >= 0 { s += ring[(r - d) & (size - 1)] * g }
        p[i] = s * leak + Float.random(in: -0.0008...0.0008); r += 1
    }
    return 0
}
mic.attach(source); mic.attach(player); mic.connect(source, to: mic.mainMixerNode, format: mono); mic.connect(player, to: mic.mainMixerNode, format: mono)
try! mic.start(); player.play(); print("sala"); fflush(stdout)
func load(_ path: String, _ gain: Float) -> AVAudioPCMBuffer {
    let f = try! AVAudioFile(forReading: URL(fileURLWithPath: path)), a = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: AVAudioFrameCount(f.length))!; try! f.read(into: a)
    let c = AVAudioConverter(from: f.processingFormat, to: mono)!, o = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: AVAudioFrameCount(Double(f.length) * 48000 / f.processingFormat.sampleRate) + 4096)!
    var given = false; c.convert(to: o, error: nil) { _, s in if given { s.pointee = .endOfStream; return nil }; given = true; s.pointee = .haveData; return a }
    for i in 0..<Int(o.frameLength) { o.floatChannelData![0][i] *= gain }
    return o
}
Thread { var last = 0; while true { Thread.sleep(forTimeInterval: 5); print("sala: pulos", jumps, "buracos", holes, "atraso", w - r); print("falante", w - last, "pico", (0..<48000).map { abs(ring[($0 + w - 48000) & (size - 1)]) }.max()!); fflush(stdout); last = w } }.start()
while let line = readLine() {
    let p = line.split(separator: " ").map(String.init)
    if p[0] == "eco" { leak = Float(p[1])! }
    if p[0] == "play" { let b = load(p[1], Float(p[2])!); player.scheduleBuffer(b) { print("tocou \(Int(Date().timeIntervalSince1970 * 1000))"); fflush(stdout) } }
}
