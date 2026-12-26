import SceneKit
import SwiftUI

/// Everything you've cooked, laid out on one long table. Your photos are on the plates.
struct CookedTableScreen: View {
    @Environment(Store.self) private var store
    @State private var stage = Stage()
    @State private var row = 0.0

    private var logs: [CookLog] { Array(store.logs.sorted { $0.date > $1.date }.prefix(24)) }
    private var rows: Int { max(1, (logs.count + 1) / 2) }

    var body: some View {
        ZStack(alignment: .top) {
            Table()
            StageView(stage: stage)
                .gesture(DragGesture().onChanged { v in move(by: -Double(v.translation.height) / 110) }.onEnded { _ in last = row })
                .ignoresSafeArea(edges: .bottom)
                .accessibilityElement().accessibilityLabel(logs.isEmpty ? "An empty table" : "A table of your dinners: " + logs.map(\.recipeName).joined(separator: ", "))
            VStack(alignment: .leading, spacing: 4) {
                Text("Your table").title()
                Text(logs.isEmpty ? "Cook something and it gets a place." : "Drag to walk along it. Newest first.").say()
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 24)
        }
        .foregroundStyle(Color.ink)
        .sensoryFeedback(.selection, trigger: Int(row.rounded()))
        .onAppear(perform: lay)
    }

    @State private var last = 0.0
    private func move(by d: Double) {
        row = min(Double(rows - 1), max(0, last + d))
        stage.look(distance: 17, pitch: 52, at: SCNVector3(0, 0, Float(row) * 4.4 + 2))
    }

    private func lay() {
        stage.clear()
        for (i, log) in logs.enumerated() {
            let place = SCNNode()
            place.position = SCNVector3(i % 2 == 0 ? -2.0 : 2.0, -0.2, Float(i / 2) * 4.4 + (i % 2 == 0 ? 0 : 1.1))
            if let data = log.photo, let image = UIImage(data: data) {
                place.addChildNode(Models3D.fitted("plate", width: 3.7))
                let disc = SCNCylinder(radius: 1.28, height: 0.04); disc.radialSegmentCount = 64
                let top = SCNMaterial.solid(.white, rough: 0.55); top.diffuse.contents = image
                disc.materials = [.solid(UIColor(white: 0.9, alpha: 1)), top, .solid(UIColor(white: 0.9, alpha: 1))]
                let n = SCNNode(geometry: disc); n.position.y = 0.2
                place.addChildNode(n)
            } else {
                let plate = PlateBuilder.plate(for: store.recipe(log.recipeID)?.ingredients.map(\.name) ?? [])
                plate.scale = SCNVector3(0.77, 0.77, 0.77)
                place.addChildNode(plate)
            }
            stage.world.addChildNode(place)
        }
        move(by: 0)
    }
}
