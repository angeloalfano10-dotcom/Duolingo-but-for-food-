import AVFoundation
import QuartzCore
import Speech
import Vision

/// Cooking with messy fingers: say what you want, or wave past the front camera.
/// Both only run while the switch is on, and nothing is recorded or sent anywhere by us.
@Observable final class HandsFree {
    nonisolated enum Command: Sendable, Equatable { case next, back, howLong, repeatStep, startTimer }

    private(set) var on = false
    private(set) var listening = false
    private(set) var watching = false
    private(set) var problem: String?

    @ObservationIgnored private var voice: Ear?
    @ObservationIgnored private var eye: Eye?
    @ObservationIgnored private var act: ((Command) -> Void)?

    nonisolated static func command(in heard: String) -> Command? {
        let words = heard.lowercased().split { !$0.isLetter }.map(String.init)
        guard let last = words.last else { return nil }
        let tail = words.suffix(4).joined(separator: " ")
        if tail.hasSuffix("how long") || tail.hasSuffix("how long left") || tail.hasSuffix("time left") { return .howLong }
        if tail.hasSuffix("start timer") || tail.hasSuffix("start the timer") || tail.hasSuffix("set a timer") { return .startTimer }
        switch last {
        case "next": return .next
        case "back": return .back
        case "again", "repeat": return .repeatStep
        default: return nil
        }
    }

    func start(_ act: @escaping (Command) -> Void) async {
        self.act = act
        on = true; problem = nil
        let speech = await Self.askSpeech()
        let mic = await AVAudioApplication.requestRecordPermission()
        let camera = await AVCaptureDevice.requestAccess(for: .video)
        guard on else { return }
        if speech && mic {
            let ear = Ear { [weak self] command in Task { @MainActor in self?.act?(command) } }
            listening = ear.start(); voice = ear
        }
        if camera {
            let e = Eye { [weak self] forward in Task { @MainActor in self?.act?(forward ? .next : .back) } }
            watching = e.start(); eye = e
        }
        if !listening && !watching { problem = "Turn on the microphone or camera for Butterthumb in Settings."; on = false }
    }

    func stop() {
        on = false; listening = false; watching = false
        voice?.stop(); voice = nil
        eye?.stop(); eye = nil
    }

    private nonisolated static func askSpeech() async -> Bool {
        await withCheckedContinuation { done in SFSpeechRecognizer.requestAuthorization { done.resume(returning: $0 == .authorized) } }
    }
}

/// Listens on a background thread.
private nonisolated final class Ear: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let recogniser = SFSpeechRecognizer()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var stopped = false
    private var used = 0
    private let heard: @Sendable (HandsFree.Command) -> Void
    private let queue = DispatchQueue(label: "app.butterthumb.ear")

    init(heard: @escaping @Sendable (HandsFree.Command) -> Void) { self.heard = heard }

    func start() -> Bool {
        guard let recogniser, recogniser.isAvailable else { return false }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .measurement, options: [.mixWithOthers, .defaultToSpeaker, .duckOthers])
        try? session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0 else { return false }
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in self?.request?.append(buffer) }
        engine.prepare()
        guard (try? engine.start()) != nil else { return false }
        listen()
        return true
    }

    /// Recognition ends by itself after a while, so it's started again each time.
    private func listen() {
        guard !stopped, let recogniser else { return }
        let r = SFSpeechAudioBufferRecognitionRequest()
        r.shouldReportPartialResults = true
        if recogniser.supportsOnDeviceRecognition { r.requiresOnDeviceRecognition = true }
        r.contextualStrings = ["next", "back", "how long", "repeat", "start timer"]
        request = r; used = 0
        task = recogniser.recognitionTask(with: r) { [weak self] result, error in
            guard let self else { return }
            let text = result?.bestTranscription.formattedString, ended = result?.isFinal == true, failed = error != nil
            queue.async {
                if let text {
                    let words = text.split(separator: " ")
                    if words.count > self.used, let c = HandsFree.command(in: words.suffix(words.count - self.used).joined(separator: " ")) {
                        self.used = words.count
                        self.heard(c)
                    }
                }
                if ended || failed, !self.stopped {
                    self.request = nil; self.task = nil
                    self.queue.asyncAfter(deadline: .now() + 0.4) { self.listen() }
                }
            }
        }
    }

    func stop() {
        stopped = true
        task?.cancel(); request?.endAudio()
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}

/// Watches for a hand sweeping across the front camera.
private nonisolated final class Eye: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    private let session = AVCaptureSession()
    private let queue = DispatchQueue(label: "app.butterthumb.eye")
    private let waved: @Sendable (Bool) -> Void
    private var trail: [(x: CGFloat, at: CFTimeInterval)] = []
    private var rest: CFTimeInterval = 0
    private var frame = 0

    init(waved: @escaping @Sendable (Bool) -> Void) { self.waved = waved }

    func start() -> Bool {
        guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front), let input = try? AVCaptureDeviceInput(device: camera), session.canAddInput(input) else { return false }
        session.sessionPreset = .vga640x480
        session.addInput(input)
        let output = AVCaptureVideoDataOutput()
        output.alwaysDiscardsLateVideoFrames = true
        output.setSampleBufferDelegate(self, queue: queue)
        guard session.canAddOutput(output) else { return false }
        session.addOutput(output)
        queue.async { self.session.startRunning() }
        return true
    }

    func stop() { queue.async { self.session.stopRunning() } }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        frame += 1
        guard frame % 3 == 0, let pixels = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let request = VNDetectHumanHandPoseRequest()
        request.maximumHandCount = 1
        // Upright as the person sees the screen, mirrored like a selfie.
        try? VNImageRequestHandler(cvPixelBuffer: pixels, orientation: .leftMirrored).perform([request])
        let now = CACurrentMediaTime()
        guard let hand = request.results?.first, let wrist = try? hand.recognizedPoint(.middleMCP), wrist.confidence > 0.4 else { trail.removeAll { now - $0.at > 0.6 }; return }
        trail.append((wrist.location.x, now))
        trail.removeAll { now - $0.at > 0.6 }
        guard now > rest, let first = trail.first, trail.count > 2 else { return }
        let travel = wrist.location.x - first.x
        if abs(travel) > 0.32 {
            rest = now + 1.4
            trail = []
            // Right to left turns the page forward.
            waved(travel < 0)
        }
    }
}
