import ARKit
import SceneKit
import SwiftUI

/// Puts a dinner together from its ingredient models.
enum PlateBuilder {
    static func plate(for ingredients: [String]) -> SCNNode {
        let map = KitchenMap.shared
        let root = SCNNode()
        root.addChildNode(Models3D.fitted("plate", width: 4.8))
        var seen = Set<String>(), solids: [String] = [], herbs: [String] = [], sauce: UInt32?
        // Seasonings and the fat in the pan don't show on a finished plate.
        let hidden: Set<String> = ["oil", "olive_oil", "water", "salt", "sugar", "flour", "baking_powder", "yeast", "gelatine", "extract", "jar", "tin", "egg_yolk"]
        for line in ingredients {
            guard let a = map.asset(for: line), !hidden.contains(a), seen.insert(a).inserted else { continue }
            switch map.look(a) {
            case .liquid: if sauce == nil { sauce = map.colour(a) }
            case .powder: continue
            case .leaves: herbs.append(a)
            case .bits, .whole: solids.append(a)
            }
        }
        if let sauce {
            let disc = SCNCylinder(radius: 1.35, height: 0.06); disc.radialSegmentCount = 64
            disc.materials = [.solid(UIColor(hex: sauce), rough: 0.08)]
            let n = SCNNode(geometry: disc); n.position.y = 0.24; n.scale = SCNVector3(1, 1, 0.9)
            root.addChildNode(n)
        }
        // The main thing sits in the middle, the rest around it.
        for (i, a) in solids.prefix(6).enumerated() {
            if map.look(a) == .whole {
                let item = Models3D.fitted(a, width: i == 0 ? 2.0 : 1.0)
                let angle = Float(i) * 2.399
                item.position = SCNVector3(i == 0 ? 0 : cos(angle) * 1.05, 0.26, i == 0 ? 0 : sin(angle) * 0.9)
                item.eulerAngles.y = angle * 1.7
                root.addChildNode(item)
            } else {
                for k in 0..<9 {
                    let angle = Float(k) * 2.399 + Float(i) * 1.1, d = 1.25 * ((Float(k) + 0.6) / 9).squareRoot()
                    var piece = Models3D.node("bit_\(a == "red_onion" || a == "shallot" ? "onion" : a)")
                    if piece.childNodes.isEmpty {
                        let cube = SCNBox(width: 0.22, height: 0.17, length: 0.22, chamferRadius: 0.06)
                        cube.materials = [.solid(UIColor(hex: map.colour(a)), rough: 0.42)]
                        piece = SCNNode(geometry: cube)
                    }
                    piece.scale = SCNVector3(1.1, 1.1, 1.1)
                    piece.position = SCNVector3(cos(angle) * d, 0.34 + Float((k + i) % 3) * 0.07, sin(angle) * d * 0.9)
                    piece.eulerAngles.y = angle * 3.1
                    root.addChildNode(piece)
                }
            }
        }
        for (i, a) in herbs.prefix(2).enumerated() {
            for k in 0..<5 {
                let leaf = Models3D.node("leaf")
                Models3D.repaint(leaf, multiply: a == "red_cabbage" ? UIColor(red: 0.8, green: 0.45, blue: 1, alpha: 1) : .white)
                let angle = Float(k) * 2.1 + Float(i) * 2.9
                leaf.position = SCNVector3(cos(angle) * 0.55, 0.62 + Float(k) * 0.03, sin(angle) * 0.5)
                leaf.eulerAngles.y = angle * 2
                root.addChildNode(leaf)
            }
        }
        return root
    }
}

/// The finished plate, turning slowly. Drag to look round it.
struct PlateStage: View {
    @Environment(\.accessibilityReduceMotion) private var still
    let ingredients: [String]
    @State private var stage = Stage()

    var body: some View {
        StageView(stage: stage, turnable: true)
            .onAppear {
                stage.clear()
                let plate = PlateBuilder.plate(for: ingredients)
                plate.position.y = -0.2
                stage.world.addChildNode(plate)
                stage.look(distance: 12.5, pitch: 40, at: SCNVector3(0, 0.2, 0))
                if !still {
                    plate.scale = SCNVector3(0.7, 0.7, 0.7)
                    let settle = SCNAction.scale(to: 1, duration: 0.7); settle.timingMode = .easeOut
                    plate.runAction(.group([settle, .rotateBy(x: 0, y: .pi, z: 0, duration: 1.4)]))
                    plate.runAction(.sequence([.wait(duration: 1.4), .repeatForever(.rotateBy(x: 0, y: 2 * .pi, z: 0, duration: 24))]))
                }
            }
            .accessibilityElement().accessibilityLabel("Your finished plate")
    }
}

/// The plate at its real size on the table in front of you, through the camera.
struct ARPlate: UIViewRepresentable {
    static var works: Bool { ARWorldTrackingConfiguration.isSupported }
    let ingredients: [String]

    func makeCoordinator() -> Keeper { Keeper(ingredients: ingredients) }

    func makeUIView(context: Context) -> ARSCNView {
        let view = ARSCNView()
        view.automaticallyUpdatesLighting = true
        view.autoenablesDefaultLighting = true
        view.scene.lightingEnvironment.contents = Daylight.at().surroundings()
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal]
        view.session.run(config)
        view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Keeper.tap(_:))))
        context.coordinator.view = view
        return view
    }
    func updateUIView(_ uiView: ARSCNView, context: Context) {}
    static func dismantleUIView(_ uiView: ARSCNView, coordinator: Keeper) { uiView.session.pause() }

    final class Keeper: NSObject {
        let ingredients: [String]
        weak var view: ARSCNView?
        private var placed: SCNNode?
        init(ingredients: [String]) { self.ingredients = ingredients }

        @objc func tap(_ g: UITapGestureRecognizer) {
            guard let view, let query = view.raycastQuery(from: g.location(in: view), allowing: .estimatedPlane, alignment: .horizontal), let hit = view.session.raycast(query).first else { return }
            if placed == nil {
                let n = PlateBuilder.plate(for: ingredients)
                // A model unit is ten centimetres. The plate is about 27 cm across.
                n.scale = SCNVector3(0.057, 0.057, 0.057)
                view.scene.rootNode.addChildNode(n)
                placed = n
            }
            let t = hit.worldTransform.columns.3
            placed?.position = SCNVector3(t.x, t.y + 0.005, t.z)
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        }
    }
}

struct ARPlateScreen: View {
    @Environment(\.dismiss) private var dismiss
    let ingredients: [String]
    var body: some View {
        ZStack(alignment: .bottom) {
            ARPlate(ingredients: ingredients).ignoresSafeArea()
            VStack(spacing: 12) {
                Text("Point at your table, then tap it.").font(.bold(17)).padding(.horizontal, 18).frame(minHeight: 40).glassEffect(.regular, in: .capsule)
                Button("Done") { dismiss() }.buttonStyle(MainButton(light: true))
            }
            .padding(20)
        }
    }
}
