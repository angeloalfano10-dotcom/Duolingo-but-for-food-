import AVFoundation

/// Reads a step out loud, so nobody has to touch the phone with floury hands.
@MainActor final class Speaker {
    static let shared = Speaker()
    private let voice = AVSpeechSynthesizer()
    func say(_ text: String) {
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio, options: .duckOthers)
        voice.stopSpeaking(at: .immediate)
        voice.speak(AVSpeechUtterance(string: text))
    }
    func stop() { voice.stopSpeaking(at: .immediate) }
}
