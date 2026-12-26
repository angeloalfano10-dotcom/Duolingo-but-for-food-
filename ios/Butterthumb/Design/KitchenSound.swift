import AVFoundation

/// Sizzle, bubbles, knife and timer sounds, all made on the spot so there's nothing to download.
final class KitchenSound {
    static let shared = KitchenSound()
    nonisolated enum Kind: Sendable { case quiet, sizzle, bubbles }

    private let engine = AVAudioEngine()
    private let knife = AVAudioPlayerNode()
    private let dial = Dial()
    private var source: AVAudioSourceNode?
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!

    /// What the audio thread reads. Plain numbers, so a late read only means a slightly late change.
    private nonisolated final class Dial: @unchecked Sendable {
        var kind = Kind.quiet
        var heat: Float = 0.5
        var level: Float = 0
        var seed: UInt32 = 0x1234_5678
        var smooth: Float = 0, pop: Float = 0, phase: Float = 0, pitch: Float = 300
        func random() -> Float { seed = seed &* 1_664_525 &+ 1_013_904_223; return Float(seed >> 8) / Float(0x00FF_FFFF) * 2 - 1 }

        func next() -> Float {
            let target: Float = kind == .quiet ? 0 : 1
            level += (target - level) * 0.00008
            guard level > 0.001 else { return 0 }
            let white = random()
            if kind == .sizzle {
                // Hiss with the low part taken out, plus spits that come more often the hotter it is.
                smooth += (white - smooth) * 0.35
                if abs(random()) < 0.00008 + heat * 0.0007 { pop = 1 }
                pop *= 0.985
                return ((white - smooth) * (0.05 + heat * 0.11) + white * pop * 0.35) * level
            }
            // Bubbles: short rising blips over a low rumble.
            if abs(random()) < 0.00005 + heat * 0.00035 { pop = 1; pitch = 180 + abs(random()) * 420; phase = 0 }
            pop *= 0.9985; pitch *= 1.00012
            phase += pitch / 44_100
            smooth += (white - smooth) * 0.02
            return (sin(phase * 2 * .pi) * pop * pop * 0.16 + smooth * 0.25 * heat) * level
        }
    }

    private nonisolated static func makeSource(_ dial: Dial, _ format: AVAudioFormat) -> AVAudioSourceNode {
        AVAudioSourceNode(format: format) { _, _, frames, buffers in
            let list = UnsafeMutableAudioBufferListPointer(buffers)
            for i in 0..<Int(frames) {
                let v = dial.next()
                for b in list { b.mData?.assumingMemoryBound(to: Float.self)[i] = v }
            }
            return noErr
        }
    }

    private func start() -> Bool {
        if engine.isRunning { return true }
        if source == nil {
            let s = Self.makeSource(dial, format)
            engine.attach(s); engine.connect(s, to: engine.mainMixerNode, format: format)
            engine.attach(knife); engine.connect(knife, to: engine.mainMixerNode, format: format)
            source = s
        }
        // Kitchen noise sits under whatever music is playing, and obeys the silent switch.
        try? AVAudioSession.sharedInstance().setCategory(.ambient, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        return (try? engine.start()) != nil
    }

    /// Heat is 0 for barely warm to 1 for searing.
    func play(_ kind: Kind, heat: Float = 0.5) {
        dial.heat = heat
        dial.kind = kind
        if kind != .quiet { _ = start() }
    }

    /// The knock of a blade on wood.
    func knock() {
        guard start(), let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 3200), let data = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = 3200
        var noise: UInt32 = 99
        for i in 0..<3200 {
            noise = noise &* 1_664_525 &+ 1_013_904_223
            let white = Float(noise >> 8) / Float(0x00FF_FFFF) * 2 - 1, t = Float(i) / 44_100
            data[i] = sin(t * 2 * .pi * 170) * exp(-t * 70) * 0.45 + white * exp(-t * 420) * 0.25
        }
        knife.scheduleBuffer(buffer, at: nil, options: .interrupts)
        knife.play()
    }

    func stop() {
        dial.kind = .quiet
        knife.stop()
        if engine.isRunning { engine.pause() }
    }
}
