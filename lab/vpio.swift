// The Mac's voice processing opened in different ways: what level comes out of each channel.
import AVFoundation
import AudioToolbox
import CoreAudio
func log(_ s: String) { print(s); fflush(stdout) }
func def(_ sel: AudioObjectPropertySelector) -> AudioDeviceID { var a = AudioObjectPropertyAddress(mSelector: sel, mScope: kAudioObjectPropertyScopeGlobal, mElement: 0), d: AudioDeviceID = 0, z: UInt32 = 4; AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &a, 0, nil, &z, &d); return d }
func db(_ p: UnsafePointer<Float>, _ n: Int) -> Int { var s: Float = 0; for i in 0..<n { s += p[i] * p[i] }; return Int(10 * log10(Double(s) / Double(max(1, n)) + 1e-12)) }
let way = CommandLine.arguments[1]
if way.hasPrefix("motor") {
    let e = AVAudioEngine(), i = e.inputNode
    try! i.setVoiceProcessingEnabled(true)
    if way == "motor-passa" { i.isVoiceProcessingBypassed = true }
    let f = i.outputFormat(forBus: 0); log("\(way) entrada \(f) saida \(e.outputNode.inputFormat(forBus: 0)) mudo \(i.isVoiceProcessingInputMuted)")
    let tocador = AVAudioPlayerNode(); e.attach(tocador); let mono = AVAudioFormat(standardFormatWithSampleRate: f.sampleRate, channels: 1)!
    e.connect(tocador, to: e.mainMixerNode, format: mono)
    var n = 0
    i.installTap(onBus: 0, bufferSize: 1024, format: f) { b, _ in n += 1; if n % 10 == 0 { log("\(way) canais \(b.format.channelCount) " + (0..<Int(b.format.channelCount)).map { String(db(b.floatChannelData![$0], Int(b.frameLength))) }.joined(separator: " ")) } }
    do { e.prepare(); try e.start(); tocador.play() } catch { log("\(way) erro \(error)") }
    Thread.sleep(forTimeInterval: 14); exit(0)
}
var d = AudioComponentDescription(componentType: kAudioUnitType_Output, componentSubType: kAudioUnitSubType_VoiceProcessingIO, componentManufacturer: kAudioUnitManufacturer_Apple, componentFlags: 0, componentFlagsMask: 0)
var u: AudioUnit?; log("\(way) novo \(AudioComponentInstanceNew(AudioComponentFindNext(nil, &d)!, &u))")
let unit = u!
func set(_ name: String, _ p: AudioUnitPropertyID, _ s: AudioUnitScope, _ b: AudioUnitElement, _ v: UnsafeRawPointer, _ z: Int) { log("\(way) \(name) \(AudioUnitSetProperty(unit, p, s, b, v, UInt32(z)))") }
var on: UInt32 = 1, inDev = def(kAudioHardwarePropertyDefaultInputDevice), outDev = def(kAudioHardwarePropertyDefaultOutputDevice)
set("entrada", kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Input, 1, &on, 4); set("saida", kAudioOutputUnitProperty_EnableIO, kAudioUnitScope_Output, 0, &on, 4)
if way != "unidade-padrao" { set("mic", kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 1, &inDev, 4); set("falante", kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0, &outDev, 4) }
if way == "unidade-passa" { set("passa", kAUVoiceIOProperty_BypassVoiceProcessing, kAudioUnitScope_Global, 1, &on, 4) }
var duck = AUVoiceIOOtherAudioDuckingConfiguration(mEnableAdvancedDucking: false, mDuckingLevel: .min); set("baixar", kAUVoiceIOProperty_OtherAudioDuckingConfiguration, kAudioUnitScope_Global, 0, &duck, MemoryLayout.size(ofValue: duck))
var f = AudioStreamBasicDescription(mSampleRate: 48000, mFormatID: kAudioFormatLinearPCM, mFormatFlags: kAudioFormatFlagsNativeFloatPacked, mBytesPerPacket: 4, mFramesPerPacket: 1, mBytesPerFrame: 4, mChannelsPerFrame: 1, mBitsPerChannel: 32, mReserved: 0)
set("fmt mic", kAudioUnitProperty_StreamFormat, kAudioUnitScope_Output, 1, &f, MemoryLayout.size(ofValue: f)); set("fmt falante", kAudioUnitProperty_StreamFormat, kAudioUnitScope_Input, 0, &f, MemoryLayout.size(ofValue: f))
var calls = 0, sum = 0.0, seen = 0, errs = 0
let buf = UnsafeMutablePointer<Float>.allocate(capacity: 16384)
var got = AURenderCallbackStruct(inputProc: { _, flags, t, bus, n, _ in
    var l = AudioBufferList(mNumberBuffers: 1, mBuffers: AudioBuffer(mNumberChannels: 1, mDataByteSize: n * 4, mData: buf))
    let e = AudioUnitRender(unit, flags, t, 1, n, &l); if e != 0 { errs = Int(e); return e }
    for i in 0..<Int(n) { sum += Double(buf[i] * buf[i]) }; seen += Int(n); calls += 1
    if seen > 4800 { log("\(way) db \(Int(10 * log10(sum / Double(seen) + 1e-12)))"); sum = 0; seen = 0 }
    return 0 }, inputProcRefCon: nil)
set("ouvir", kAudioOutputUnitProperty_SetInputCallback, kAudioUnitScope_Global, 1, &got, MemoryLayout.size(ofValue: got))
var give = AURenderCallbackStruct(inputProc: { _, _, _, _, n, l in if let l { for b in UnsafeMutableAudioBufferListPointer(l) { memset(b.mData, 0, Int(b.mDataByteSize)) } }; return 0 }, inputProcRefCon: nil)
set("tocar", kAudioUnitProperty_SetRenderCallback, kAudioUnitScope_Input, 0, &give, MemoryLayout.size(ofValue: give))
log("\(way) abre \(AudioUnitInitialize(unit)) \(AudioOutputUnitStart(unit))")
Thread.sleep(forTimeInterval: 14); log("\(way) chamadas \(calls) erro \(errs)"); exit(0)
