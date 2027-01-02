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
let ear = AVAudioEngine(), mic = AVAudioEngine(), player = AVAudioPlayerNode()
use(ear.inputNode.audioUnit!, device("BlackHole 16ch"))
let sink = AVAudioSinkNode { _, n, list in
    let b = UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: list)); guard let p = b[0].mData?.assumingMemoryBound(to: Float.self) else { return 0 }
    let step = Int(b[0].mNumberChannels)
    for i in 0..<Int(n) { ring[(w + i) & (size - 1)] = p[i * step] }
    w += Int(n); return 0
}
ear.attach(sink); ear.connect(ear.inputNode, to: sink, format: nil)
use(mic.outputNode.audioUnit!, device("BlackHole 2ch"))
let mono = AVAudioFormat(standardFormatWithSampleRate: 48000, channels: 1)!
// Direct sound and four early echoes of a desk and a wall, in samples and gain.
let taps: [(Int, Float)] = [(0, 1), (173, 0.5), (431, 0.35), (1103, 0.25), (2311, 0.15)]
let source = AVAudioSourceNode(format: mono) { _, _, n, list in
    let p = UnsafeMutableAudioBufferListPointer(list)[0].mData!.assumingMemoryBound(to: Float.self)
    if r < 0 || w - r > 9600 { r = max(0, w - 1024) }
    for i in 0..<Int(n) {
        if r >= w { p[i] = 0; continue }
        var s: Float = 0; for (d, g) in taps where r - d >= 0 { s += ring[(r - d) & (size - 1)] * g }
        p[i] = s * leak + Float.random(in: -0.0008...0.0008); r += 1
    }
    return 0
}
mic.attach(source); mic.attach(player); mic.connect(source, to: mic.mainMixerNode, format: mono); mic.connect(player, to: mic.mainMixerNode, format: mono)
try! ear.start(); try! mic.start(); player.play(); print("sala"); fflush(stdout)
func load(_ path: String, _ gain: Float) -> AVAudioPCMBuffer {
    let f = try! AVAudioFile(forReading: URL(fileURLWithPath: path)), a = AVAudioPCMBuffer(pcmFormat: f.processingFormat, frameCapacity: AVAudioFrameCount(f.length))!; try! f.read(into: a)
    let c = AVAudioConverter(from: f.processingFormat, to: mono)!, o = AVAudioPCMBuffer(pcmFormat: mono, frameCapacity: AVAudioFrameCount(Double(f.length) * 48000 / f.processingFormat.sampleRate) + 4096)!
    var given = false; c.convert(to: o, error: nil) { _, s in if given { s.pointee = .endOfStream; return nil }; given = true; s.pointee = .haveData; return a }
    for i in 0..<Int(o.frameLength) { o.floatChannelData![0][i] *= gain }
    return o
}
while let line = readLine() {
    let p = line.split(separator: " ").map(String.init)
    if p[0] == "eco" { leak = Float(p[1])! }
    if p[0] == "play" { let b = load(p[1], Float(p[2])!); player.scheduleBuffer(b) { print("tocou \(Int(Date().timeIntervalSince1970 * 1000))"); fflush(stdout) } }
}
