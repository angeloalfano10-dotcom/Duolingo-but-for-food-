import SceneKit
import SwiftUI

/// The 3D table above the steps. It does what the step says, and answers to the cook's hand.
struct CookStage: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let recipe: Recipe
    let step: Int
    let text: String
    @Binding var panel: Panel
    @State private var scene = CookScene()
    @State private var browning = 0.0
    @State private var strokes = 0
    @State private var readyForPan = false
    @AppStorage("kitchenSound") private var sound = true

    enum Panel: Equatable { case none, doneness, burning }

    private var names: [String] { recipe.ingredients.map(\.name) }
    private func mentions(_ i: Int) -> [String] { KitchenMap.shared.mentioned(in: recipe.steps[i].text, from: names) }

    var body: some View {
        ZStack(alignment: .bottom) {
            StageView(stage: scene.stage, still: still)
                .contentShape(.rect)
                .onTapGesture { chop() }
                .gesture(DragGesture(minimumDistance: 14).onEnded { v in if abs(v.translation.height) > 14 { chop() } })
            caption
        }
        .overlay(alignment: .topTrailing) {
            Button { sound.toggle() } label: { Image(systemName: sound ? "speaker.wave.2.fill" : "speaker.slash.fill").font(.system(size: 14, weight: .semibold)).frame(width: 44, height: 44) }
                .buttonStyle(.press).opacity(0.7).padding(.trailing, 14).accessibilityLabel(sound ? "Turn kitchen sounds off" : "Turn kitchen sounds on")
        }
        .onAppear { set() }
        .onDisappear { KitchenSound.shared.stop() }
        .onChange(of: step) { _, _ in panel = .none; set() }
        .onChange(of: panel) { old, new in
            if new == .burning { scene.rescue(); KitchenSound.shared.play(sound ? .sizzle : .quiet, heat: 1) }
            else if old == .burning { set() }
            if new == .doneness { scene.brown(browning) } else if old == .doneness { scene.brown(0) }
        }
        .onChange(of: browning) { _, b in scene.brown(b) }
        .onChange(of: sound) { _, _ in noise() }
        .onChange(of: Tilt.shared.lean) { _, lean in if !still { scene.tilt(lean) } }
        .sensoryFeedback(.impact(weight: .heavy, intensity: 0.9), trigger: strokes)
        .sensoryFeedback(.selection, trigger: Int(browning * 8))
        .sensoryFeedback(.warning, trigger: panel == .burning)
        .accessibilityElement(children: .contain)
    }

    /// VoiceOver hears what the pan should look like.
    private var described: String {
        let shown = mentions(min(step, recipe.steps.count - 1)).map { $0.replacingOccurrences(of: "_", with: " ") }
        let what = shown.isEmpty ? "" : " with " + Engine.list(shown)
        let place = switch scene.vessel { case .pan: "A frying pan"; case .pot: "A pot"; case .bowl: "A bowl"; case .board: "A chopping board"; case .tray: "A baking tray"; case .oven: "The oven"; case .plate: "A plate"; default: "The counter" }
        return "\(place)\(what). \(scene.move.name)."
    }

    @ViewBuilder private var caption: some View {
        VStack(spacing: 8) {
            if scene.cutting != nil, scene.strokes > 0 {
                Text("Tap to chop").font(.bold(17)).padding(.horizontal, 16).frame(minHeight: 36).glassEffect(.regular, in: .capsule)
            }
            if readyForPan {
                Button("Into the pan") { scene.intoThePan(); readyForPan = false; noise(.sizzle) }
                    .font(.bold(17)).buttonStyle(.press).padding(.horizontal, 20).frame(minHeight: 44).glassEffect(.regular.interactive(), in: .capsule)
            }
            if panel == .doneness {
                VStack(spacing: 4) {
                    Slider(value: $browning).tint(Color.glow).accessibilityLabel("How brown")
                    Text(browning < 0.2 ? "Raw" : browning < 0.45 ? "Softened, still pale" : browning < 0.7 ? "Golden. Smells sweet." : browning < 0.9 ? "Deep golden, edges crisp" : "Too far. Take it off.").font(.bold(16))
                    Text("Compare by colour and by sound, then cut to check anything raw inside.").font(.plain(13)).opacity(0.75).multilineTextAlignment(.center)
                }
                .padding(14).glassEffect(.regular, in: .rect(cornerRadius: 20))
            }
            if panel == .burning {
                Text("Off the heat. Move what isn't burnt to a clean pan. Leave the dark bits behind.").font(.bold(16)).multilineTextAlignment(.center).padding(14).glassEffect(.regular, in: .rect(cornerRadius: 20))
            }
        }
        .padding(.horizontal, 24).padding(.bottom, 6)
        .accessibilityElement(children: .contain).accessibilityLabel(described)
    }

    private func set() {
        guard recipe.steps.indices.contains(step) else { return }
        let read = Move.read(text)
        let now = mentions(step)
        // What earlier steps left in the same vessel is still there.
        var before: [String] = []
        for i in 0..<step where Move.read(recipe.steps[i].text).vessel == read.vessel {
            for n in mentions(i) where !before.contains(n) && !now.contains(n) { before.append(n) }
        }
        browning = 0; readyForPan = false
        scene.show(read.move, in: read.vessel, now: now, before: before)
        noise()
    }

    private func chop() {
        guard scene.cutting != nil, scene.strokes > 0 else { return }
        strokes += 1
        if sound { KitchenSound.shared.knock() }
        if scene.chop() { Task { try? await Task.sleep(for: .seconds(0.45)); withAnimation { readyForPan = true } } }
    }

    private func noise(_ forced: KitchenSound.Kind? = nil) {
        guard sound else { KitchenSound.shared.play(.quiet); return }
        let low = text.lowercased()
        let heat: Float = low.contains("high heat") || low.contains("very hot") ? 0.95 : low.contains("low heat") || low.contains("gently") || low.contains("gentle") ? 0.2 : 0.55
        let kind: KitchenSound.Kind = forced ?? (scene.move.motion == .simmer ? .bubbles
            : [.sear, .flip].contains(scene.move.motion) || (scene.vessel == .pan && [.stir, .heat].contains(scene.move.motion)) ? .sizzle : .quiet)
        KitchenSound.shared.play(kind, heat: heat)
    }
}

/// Cut sizes drawn at their real size, so you can hold an onion against the screen.
struct SizeSheet: View {
    @Environment(\.displayScale) private var scale
    /// iPhones pack about 153 points into an inch, iPads about 132.
    private var mm: CGFloat { (scale >= 3 ? 153 : UIDevice.current.userInterfaceIdiom == .pad ? 132 : 163) / 25.4 }
    private let cuts: [(String, CGFloat, String)] = [("Mince", 2, "Garlic and herbs that melt into a sauce."), ("Fine dice", 4, "Onion for a soffritto."), ("Dice", 10, "The usual, for stews and sauces."), ("Chunks", 20, "Potatoes to roast, meat to braise.")]

    var body: some View {
        Sheet {
            Text("Actual size").title(31)
            Text("Hold a piece against the screen.").say().padding(.top, 6).padding(.bottom, 18)
            ForEach(cuts, id: \.0) { name, size, use in
                HStack(spacing: 18) {
                    HStack(spacing: 5) { ForEach(0..<3, id: \.self) { _ in RoundedRectangle(cornerRadius: size * mm * 0.14).fill(Color(red: 0.93, green: 0.86, blue: 0.66)).frame(width: size * mm, height: size * mm).shadow(radius: 1.5, y: 1) } }
                        .frame(width: 3 * 20 * mm + 10, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) { Text("\(name), \(Int(size)) mm").font(.bold(18)); Text(use).font(.plain(14)).foregroundStyle(Color.softInk) }
                }
                .padding(.vertical, 12).accessibilityElement(children: .combine)
            }
        }
        .preferredColorScheme(.light).presentationDetents([.large])
    }
}

/// Things drop onto the counter as you get them out.
struct CounterView: View {
    let out: [String]
    @State private var counter = Counter()

    var body: some View {
        StageView(stage: counter.stage)
            .onAppear { counter.show(out) }
            .onChange(of: out) { _, names in counter.show(names) }
            .accessibilityLabel(out.isEmpty ? "An empty counter" : "On the counter: \(out.count) things")
    }

    final class Counter {
        let stage = Stage()
        private var placed: [String: SCNNode] = [:]

        init() {
            let board = Models3D.fitted("board", width: 9)
            board.position.y = -0.5
            stage.world.addChildNode(board)
            stage.look(distance: 16.5, pitch: 50)
        }

        /// - Parameter lines: ingredient names, one for each thing that's out.
        func show(_ lines: [String]) {
            for (line, node) in placed where !lines.contains(line) {
                node.runAction(.sequence([.group([.fadeOut(duration: 0.2), .moveBy(x: 0, y: 1, z: 0, duration: 0.2)]), .removeFromParentNode()]))
                placed[line] = nil
            }
            for line in lines where placed[line] == nil {
                let n = Models3D.fitted(KitchenMap.shared.asset(for: line) ?? "jar", width: 1.5)
                // Fills the board from the back left, five to a row.
                let used = Set(placed.values.compactMap { Int($0.name ?? "") })
                let slot = (0...).first { !used.contains($0) }!
                n.name = String(slot)
                n.position = SCNVector3(Float(slot % 5) * 1.7 - 3.4, Float(slot / 15) * 0.9 - 0.2, Float(slot / 5 % 3) * 1.75 - 1.7)
                let to = n.position
                n.position.y += 4
                let fall = SCNAction.move(to: to, duration: 0.4); fall.timingMode = .easeIn
                n.runAction(.sequence([fall, .moveBy(x: 0, y: 0.25, z: 0, duration: 0.1), .moveBy(x: 0, y: -0.25, z: 0, duration: 0.12)]))
                stage.world.addChildNode(n)
                placed[line] = n
            }
        }
    }
}
