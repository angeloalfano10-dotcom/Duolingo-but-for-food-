import SceneKit
import SwiftUI

/// The first thing you do in Butterthumb: chop an onion.
struct ChopIntro: View {
    var done: () -> Void
    @State private var scene = CookScene()
    @State private var strokes = 0
    @State private var finished = false

    var body: some View {
        ZStack {
            Color.dusk.overlay { RadialGradient(colors: [Color(red: 0.42, green: 0.34, blue: 0.27), .clear], center: .top, startRadius: 0, endRadius: 520) }.ignoresSafeArea()
            VStack(spacing: 0) {
                HStack { Spacer(); Button("Skip the onion", action: done).font(.bold(16)).buttonStyle(.press).frame(minHeight: 44) }.padding(.horizontal, 22)
                Text(finished ? "You can cook." : "Chop it.").title(52).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 24).padding(.top, 8).contentTransition(.opacity)
                Text(finished ? "That's the whole idea. We'll be right beside you." : "Swipe down on the onion, like a knife.").font(.plain(18)).opacity(0.82).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 24).padding(.top, 6)
                StageView(stage: scene.stage)
                    .contentShape(.rect)
                    .onTapGesture { chop() }
                    .gesture(DragGesture(minimumDistance: 20).onChanged { _ in }.onEnded { _ in chop() })
                    .accessibilityElement().accessibilityLabel("An onion on a board").accessibilityHint("Chops it").accessibilityAddTraits(.isButton).accessibilityAction { chop() }
                Button(finished ? "Start" : "\(max(0, scene.strokes)) to go") { if finished { done() } else { chop() } }
                    .buttonStyle(MainButton(light: true)).padding(.horizontal, 20).padding(.bottom, 10)
            }
        }
        .foregroundStyle(.white).preferredColorScheme(.dark)
        .sensoryFeedback(.impact(weight: .heavy), trigger: strokes)
        .sensoryFeedback(.success, trigger: finished)
        .onAppear { scene.show(Move.all[0], in: .board, now: ["onion"], before: []) }
        .onDisappear { KitchenSound.shared.stop() }
    }

    private func chop() {
        guard !finished, scene.strokes > 0 else { return }
        strokes += 1
        KitchenSound.shared.knock()
        guard scene.chop() else { return }
        Task {
            try? await Task.sleep(for: .seconds(0.7))
            scene.intoThePan()
            KitchenSound.shared.play(.sizzle, heat: 0.7)
            withAnimation(.spring(duration: 0.6)) { finished = true }
        }
    }
}
