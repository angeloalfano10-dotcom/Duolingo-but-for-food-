import CoreMotion
import SwiftUI

/// Which way the phone is leaning, so light and food can answer to the hand.
@Observable @MainActor final class Tilt {
    static let shared = Tilt()
    private(set) var lean: CGSize = .zero
    private let motion = CMMotionManager()

    func start() {
        guard motion.isDeviceMotionAvailable, !motion.isDeviceMotionActive else { return }
        motion.deviceMotionUpdateInterval = 1 / 30
        motion.startDeviceMotionUpdates(to: .main) { [weak self] data, _ in
            guard let g = data?.gravity else { return }
            let x = max(-0.5, min(0.5, g.x)), y = max(-0.5, min(0.5, g.y + 0.7))
            MainActor.assumeIsolated {
                guard let self else { return }
                self.lean = CGSize(width: self.lean.width * 0.82 + x * 0.36, height: self.lean.height * 0.82 + y * 0.36)
            }
        }
    }
    func stop() { motion.stopDeviceMotionUpdates(); lean = .zero }
}

/// Steam over a hot dish. Still for people who ask for less movement.
struct Steam: View {
    @Environment(\.accessibilityReduceMotion) private var still
    private let began = Date.now
    var body: some View {
        if !still {
            TimelineView(.animation(minimumInterval: 1 / 30)) { t in
                GeometryReader { g in
                    Rectangle().fill(.white)
                        .colorEffect(ShaderLibrary.steam(.float2(g.size), .float(t.date.timeIntervalSince(began))))
                }
            }
            .allowsHitTesting(false).accessibilityHidden(true)
        }
    }
}

/// The colour of the dinner itself, washing across the table.
struct Glow: View {
    let recipe: Recipe?
    @Environment(\.displayScale) private var scale
    var body: some View {
        ZStack {
            if let picture {
                Image(uiImage: picture).resizable().scaledToFill()
                    .frame(width: 340, height: 340).clipShape(.circle)
                    .saturation(1.7).blur(radius: 90).opacity(0.62)
                    .id(recipe?.id).transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.8), value: recipe?.id)
        .allowsHitTesting(false).accessibilityHidden(true)
    }
    private var picture: UIImage? {
        guard let recipe else { return nil }
        if let p = recipe.photo { return PictureCache.shared.image(p, id: recipe.id.uuidString, size: 160) }
        if let a = recipe.art { return PictureCache.shared.art(a, size: 160) }
        return Painter.image(name: recipe.name, ingredients: recipe.ingredients.map(\.name), size: 128)
    }
}
