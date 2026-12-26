import SceneKit
import SwiftUI

/// What one step of a recipe looks like on the table: the vessel, what's in it, the utensil and the movement.
@Observable final class CookScene {
    @ObservationIgnored let stage = Stage()
    @ObservationIgnored private let map = KitchenMap.shared
    @ObservationIgnored private let vesselNode = SCNNode()
    @ObservationIgnored private let food = SCNNode()
    @ObservationIgnored private var toolNode = SCNNode()
    @ObservationIgnored private var whole: SCNNode?
    @ObservationIgnored private var steam: SCNNode?
    private(set) var move = Move.all[6]
    private(set) var vessel = Move.Vessel.pan
    /// Knife strokes left before the thing on the board is all cut.
    private(set) var strokes = 0
    private(set) var cutting: String?

    init() {
        stage.world.addChildNode(vesselNode)
        stage.world.addChildNode(food)
        stage.look(distance: 13.5, pitch: 47, at: SCNVector3(0, 0.3, 0))
    }

    // MARK: Setting the scene

    /// - Parameters:
    ///   - now: the models this step mentions.
    ///   - before: what earlier steps already put in the same vessel.
    func show(_ move: Move, in vessel: Move.Vessel, now: [String], before: [String]) {
        self.move = move; self.vessel = vessel
        vesselNode.childNodes.forEach { $0.removeFromParentNode() }
        food.childNodes.forEach { $0.removeFromParentNode() }
        toolNode.removeFromParentNode(); toolNode = SCNNode()
        steam?.removeFromParentNode(); steam = nil
        whole = nil; strokes = 0; cutting = nil
        stage.relight()
        build(vessel)

        if move.motion == .chop, let first = now.first {
            prepare(first)
        } else if vessel == .board {
            for (i, name) in now.prefix(4).enumerated() {
                let n = Models3D.fitted(name, width: 1.5)
                n.position = spot(i, of: min(4, now.count), radius: 1.1, y: 0)
                food.addChildNode(n)
                arrive(n, delay: Double(i) * 0.12)
            }
        } else {
            fill(before, fresh: false)
            fill(now, fresh: true)
        }
        hold()
        atmosphere()
    }

    private func build(_ vessel: Move.Vessel) {
        let (name, width): (String, Float) = switch vessel {
        case .board: ("board", 5.6)
        case .pan: ("pan", 6.2)
        case .pot: ("pot", 4.6)
        case .bowl: ("mixing_bowl", 4.0)
        case .tray: ("baking_tray", 5.0)
        case .plate: ("plate", 4.8)
        case .oven: ("oven", 4.6)
        case .blender: ("blender", 2.2)
        case .sieve: ("sieve", 4.8)
        case .fridge: ("fridge", 2.4)
        case .tin: ("cake_tin", 3.8)
        case .scales: ("scales", 3.2)
        case .mortar: ("mortar", 3.0)
        }
        let n = Models3D.fitted(name, width: width)
        n.position.y = -0.3
        // The pan's handle sticks out, so the pan itself sits left of the middle.
        if vessel == .pan { n.position.x = 0.95; food.position = SCNVector3(0, 0, 0) }
        vesselNode.addChildNode(n)
    }

    /// Where the middle of the food sits for each vessel.
    private var bed: (y: Float, radius: Float) {
        switch vessel {
        case .board: (0.0, 1.5)
        case .pan: (-0.12, 1.35)
        case .pot: (0.55, 1.5)
        case .bowl: (0.15, 1.1)
        case .tray: (-0.18, 1.6)
        case .plate: (-0.1, 1.25)
        case .oven: (0.35, 0.9)
        case .blender: (1.0, 0.35)
        case .sieve: (0.3, 0.9)
        case .fridge: (0.0, 1.0)
        case .tin: (-0.15, 1.2)
        case .scales: (0.35, 0.8)
        case .mortar: (0.3, 0.6)
        }
    }

    private func spot(_ i: Int, of n: Int, radius: Float, y: Float) -> SCNVector3 {
        guard n > 1 else { return SCNVector3(0, y, 0) }
        let a = Float(i) / Float(n) * 2 * .pi - .pi * 0.75
        return SCNVector3(cos(a) * radius, y, sin(a) * radius * 0.8)
    }

    private func arrive(_ node: SCNNode, delay: Double) {
        let to = node.position
        node.position.y += 2.6; node.opacity = 0
        let fall = SCNAction.move(to: to, duration: 0.45); fall.timingMode = .easeIn
        let up = SCNAction.moveBy(x: 0, y: 0.18, z: 0, duration: 0.11); up.timingMode = .easeOut
        let down = SCNAction.moveBy(x: 0, y: -0.18, z: 0, duration: 0.12); down.timingMode = .easeIn
        node.runAction(.sequence([.wait(duration: delay), .group([.fadeIn(duration: 0.15), fall]), up, down]))
    }

    // MARK: What's in it

    private func fill(_ names: [String], fresh: Bool) {
        let n = min(names.count, 7)
        guard n > 0 else { return }
        let (y, radius) = bed
        var liquids: Float = 0
        for (i, name) in names.suffix(n).enumerated() {
            let group = SCNNode(); group.name = name
            let colour = UIColor(hex: map.colour(name))
            switch map.look(name) {
            case .liquid:
                liquids += 1
                let disc = SCNCylinder(radius: CGFloat(radius * (fresh ? 0.85 : 0.95)), height: 0.05)
                disc.radialSegmentCount = 64
                disc.materials = [.solid(colour, rough: 0.07)]
                let pool = SCNNode(geometry: disc); pool.position.y = y + liquids * 0.03
                group.addChildNode(pool)
                if fresh { pool.scale = SCNVector3(0.05, 1, 0.05); pool.runAction(.sequence([.wait(duration: 0.3), grow(to: 1, 0.9)])) }
            case .powder:
                let grain = SCNSphere(radius: 0.035); grain.segmentCount = 6; grain.materials = [.solid(colour, rough: 0.9)]
                for k in 0..<110 {
                    let a = Float(k) * 2.399 + Float(i), d = radius * 0.8 * (Float(k) / 110).squareRoot()
                    let dot = SCNNode(geometry: grain)
                    dot.position = SCNVector3(cos(a) * d, y + 0.08 + Float(k % 5) * 0.012, sin(a) * d)
                    group.addChildNode(dot)
                    if fresh { arrive(dot, delay: 0.2 + Double(k) * 0.006) }
                }
            case .bits, .leaves:
                let small = Models3D.node("bit_\(name == "red_onion" || name == "shallot" ? "onion" : name)")
                let special = !small.childNodes.isEmpty
                for k in 0..<(special ? 16 : 7) {
                    let a = Float(k) * 2.399 + Float(i) * 1.3, d = radius * 0.82 * ((Float(k) + 0.5) / (special ? 16 : 7)).squareRoot()
                    let piece: SCNNode
                    if special { piece = Models3D.node("bit_\(name == "red_onion" || name == "shallot" ? "onion" : name)"); piece.scale = SCNVector3(1.15, 1.15, 1.15) }
                    else if map.look(name) == .leaves { piece = Models3D.node("leaf"); Models3D.repaint(piece, multiply: tint(name)); piece.scale = SCNVector3(1.15, 1.15, 1.15) }
                    else {
                        // Anything without its own dice is cut as small cubes of its own colour.
                        let cube = SCNBox(width: 0.2, height: 0.16, length: 0.2, chamferRadius: 0.05)
                        cube.materials = [.solid(colour, rough: 0.45)]
                        piece = SCNNode(geometry: cube)
                    }
                    piece.position = SCNVector3(cos(a) * d, y + 0.1 + Float(k % 3) * 0.05, sin(a) * d)
                    piece.eulerAngles.y = a * 2.7
                    group.addChildNode(piece)
                    if fresh { arrive(piece, delay: 0.15 + Double(k) * 0.04 + Double(i) * 0.2) }
                }
            case .whole:
                let count = name == "egg" || n > 2 ? 1 : 2
                for k in 0..<count {
                    let item = Models3D.fitted(name, width: n == 1 ? 1.7 : 1.2)
                    item.position = spot(i * count + k, of: n * count, radius: radius * 0.5, y: y + 0.04)
                    item.eulerAngles.y = Float(i + k) * 1.9
                    group.addChildNode(item)
                    if fresh { arrive(item, delay: 0.2 + Double(i + k) * 0.18) }
                }
            }
            food.addChildNode(group)
        }
    }

    private func tint(_ name: String) -> UIColor {
        // The leaf model is green already, so this only shifts it.
        switch name {
        case "red_cabbage": UIColor(red: 0.8, green: 0.45, blue: 1, alpha: 1)
        case "sage": UIColor(red: 0.95, green: 0.95, blue: 1, alpha: 1)
        case "tortilla": UIColor(red: 1, green: 0.9, blue: 0.6, alpha: 1)
        case "ham": UIColor(red: 1, green: 0.55, blue: 0.6, alpha: 1)
        default: .white
        }
    }

    private func grow(to scale: CGFloat, _ time: Double) -> SCNAction {
        let a = SCNAction.scale(to: scale, duration: time); a.timingMode = .easeOut
        return a
    }

    // MARK: Chopping

    private func prepare(_ name: String) {
        cutting = name
        let item = Models3D.fitted(name, width: 2.6)
        item.position = SCNVector3(-0.2, 0, 0)
        food.addChildNode(item)
        whole = item
        arrive(item, delay: 0)
        strokes = max(6, slices.count)
    }

    /// The pieces the model was built from, left to right.
    private var slices: [SCNNode] {
        var found: [SCNNode] = []
        whole?.enumerateHierarchy { n, _ in if let id = n.name, id.range(of: #"_s\d+$"#, options: .regularExpression) != nil { found.append(n) } }
        return found.sorted { number($0) < number($1) }
    }
    private func number(_ n: SCNNode) -> Int { Int(n.name?.split(separator: "s").last ?? "") ?? 0 }

    /// One stroke of the knife. Returns true when there's nothing left to cut.
    @discardableResult func chop() -> Bool {
        guard strokes > 0, let item = whole else { return true }
        strokes -= 1
        let parts = slices
        let done = max(0, max(6, parts.count) - strokes)
        let width = Models3D.bounds(item).size.x
        let x: Float = -0.2 + width / 2 - width * Float(done) / Float(max(6, parts.count))
        toolNode.removeAllActions()
        toolNode.position = SCNVector3(x, 1.5, 0.35)
        let down = SCNAction.move(to: SCNVector3(x, 0.02, 0.35), duration: 0.09); down.timingMode = .easeIn
        let back = SCNAction.move(to: SCNVector3(x, 1.25, 0.35), duration: 0.18); back.timingMode = .easeOut
        toolNode.runAction(.sequence([down, back]))
        // The slice on the right of the blade falls away from the rest.
        if !parts.isEmpty, done <= parts.count {
            let piece = parts[parts.count - done]
            let slide = SCNAction.group([.moveBy(x: 0.14 + CGFloat(done % 3) * 0.02, y: 0, z: 0, duration: 0.22), .rotateBy(x: 0, y: 0, z: -0.12, duration: 0.22)])
            slide.timingMode = .easeOut
            piece.runAction(.sequence([.wait(duration: 0.08), slide]))
        }
        if strokes == 0 { toolNode.runAction(.sequence([.wait(duration: 0.35), .fadeOut(duration: 0.25)])) }
        return strokes == 0
    }

    /// Lifts what's on the board into the pan, a handful at a time.
    func intoThePan() {
        guard let name = cutting else { return }
        cutting = nil
        let old = food.childNodes + vesselNode.childNodes
        old.forEach { $0.runAction(.sequence([.group([.fadeOut(duration: 0.3), .moveBy(x: -3, y: 0, z: 0, duration: 0.3)]), .removeFromParentNode()])) }
        toolNode.removeFromParentNode(); toolNode = SCNNode()
        whole = nil
        vessel = .pan; move = Move.all.first { $0.name == "Stir" } ?? move
        build(.pan)
        fill([name], fresh: true)
        atmosphere()
    }

    // MARK: Utensil and movement

    private func hold() {
        guard let name = move.tool else { return }
        let width: Float = switch name { case "knife": 3.4; case "spoon", "tongs", "ladle": 2.9; case "whisk", "rolling_pin": 2.8; default: 2.2 }
        let model = Models3D.fitted(name, width: width)
        toolNode = SCNNode()
        toolNode.addChildNode(model)
        stage.world.addChildNode(toolNode)
        let y = bed.y
        func ease(_ a: SCNAction) -> SCNAction { a.timingMode = .easeInEaseOut; return a }
        func circle(radius: Float, height: Float, time: Double) -> SCNAction {
            // Eight points round the pan, joined smoothly.
            let points = (0...8).map { SCNVector3(cos(Float($0) / 8 * 2 * .pi) * radius, height, sin(Float($0) / 8 * 2 * .pi) * radius * 0.85) }
            let legs: [SCNAction] = points.map { SCNAction.move(to: $0, duration: time / 8) }
            return SCNAction.repeatForever(SCNAction.sequence(legs))
        }
        switch move.motion {
        case .chop:
            model.eulerAngles.y = -.pi / 2
            toolNode.position = SCNVector3(1.5, 1.25, 0.35)
        case .stir, .simmer, .fold:
            // The handle leans out of the pan and the head goes round.
            model.eulerAngles.z = 0.55; model.position.x += width * 0.38; model.position.y += 0.35
            toolNode.runAction(circle(radius: 0.55, height: y + 0.12, time: move.motion == .fold ? 2.6 : 1.7))
        case .whisk:
            model.eulerAngles.z = 1.15; model.position.x += width * 0.18; model.position.y += 0.9
            toolNode.runAction(circle(radius: 0.4, height: y + 0.1, time: 0.55))
        case .roll:
            toolNode.position = SCNVector3(0, y + 0.1, -0.9)
            toolNode.runAction(.repeatForever(.sequence([ease(.moveBy(x: 0, y: 0, z: 1.8, duration: 0.9)), ease(.moveBy(x: 0, y: 0, z: -1.8, duration: 0.9))])))
        case .grate:
            model.eulerAngles.z = 0.35
            toolNode.position = SCNVector3(0, 0.2, 0)
            toolNode.runAction(.repeatForever(.sequence([ease(.moveBy(x: 0, y: 0.25, z: 0, duration: 0.25)), ease(.moveBy(x: 0, y: -0.25, z: 0, duration: 0.25))])))
        case .spread, .peel:
            toolNode.position = SCNVector3(-0.9, y + 0.35, 0.2)
            toolNode.runAction(.repeatForever(.sequence([ease(.moveBy(x: 1.8, y: 0, z: 0, duration: 0.8)), ease(.moveBy(x: -1.8, y: 0, z: 0, duration: 0.8))])))
        case .press:
            model.eulerAngles.z = 0.15
            toolNode.position = SCNVector3(0, y + 1.0, 0)
            toolNode.runAction(.repeatForever(.sequence([ease(.moveBy(x: 0, y: -0.85, z: 0, duration: 0.35)), ease(.moveBy(x: 0, y: 0.85, z: 0, duration: 0.45))])))
        case .toss, .flip, .sear:
            model.eulerAngles.z = 0.45; model.position.x += width * 0.4; model.position.y += 0.5
            toolNode.position = SCNVector3(0.2, y + 0.1, 0.2)
            toolNode.runAction(.repeatForever(.sequence([ease(.moveBy(x: -0.3, y: 0.55, z: 0, duration: 0.5)), ease(.moveBy(x: 0.3, y: -0.55, z: 0, duration: 0.5)), .wait(duration: 0.7)])))
        case .pipe:
            toolNode.position = SCNVector3(-0.8, y + 0.2, 0)
            toolNode.runAction(.repeatForever(.sequence([ease(.moveBy(x: 1.6, y: 0, z: 0, duration: 1.4)), ease(.moveBy(x: -1.6, y: 0, z: 0, duration: 1.4))])))
        default:
            toolNode.position = SCNVector3(1.6, y + 0.3, 0.8)
        }
    }

    private func atmosphere() {
        let y = bed.y
        if [.sear, .simmer, .stir, .heat, .flip].contains(move.motion), vessel == .pan || vessel == .pot {
            let n = SCNNode(); n.position = SCNVector3(0, y + 0.25, 0)
            n.addParticleSystem(Stage.vapour(colour: UIColor(white: 1, alpha: 0.55), rate: move.motion == .simmer ? 16 : 7, radius: 1))
            stage.world.addChildNode(n); steam = n
        }
        // Everything in a hot pan jumps a little.
        if [.sear, .simmer].contains(move.motion) {
            for (i, group) in food.childNodes.enumerated() {
                for (k, piece) in group.childNodes.enumerated() where k % 2 == 0 {
                    let h = move.motion == .sear ? 0.1 : 0.06
                    piece.runAction(.sequence([.wait(duration: 1.6 + Double((k * 7 + i * 3) % 11) / 10), .repeatForever(.sequence([.moveBy(x: 0, y: h, z: 0, duration: 0.09), .moveBy(x: 0, y: -h, z: 0, duration: 0.11), .wait(duration: 0.3 + Double(k % 5) / 8)]))]))
                }
            }
        }
        switch move.motion {
        case .toss, .fold, .knead:
            food.runAction(.repeatForever(.sequence([.rotateBy(x: 0, y: 0.5, z: 0, duration: 0.8), .wait(duration: 0.4)])), forKey: "turn")
        case .blend:
            food.runAction(.repeatForever(.rotateBy(x: 0, y: 2 * .pi, z: 0, duration: 0.35)), forKey: "turn")
        case .drain:
            let n = SCNNode(); n.position = SCNVector3(0, y - 0.1, 0)
            let drip = Stage.vapour(colour: UIColor(red: 0.75, green: 0.87, blue: 1, alpha: 0.9), rate: 40, radius: 0.5)
            drip.emittingDirection = SCNVector3(0, -1, 0); drip.particleSize = 0.09; drip.particleVelocity = 2
            n.addParticleSystem(drip); stage.world.addChildNode(n); steam = n
        case .bake:
            let n = SCNNode(); n.position = SCNVector3(0, 0.5, 0)
            let l = SCNLight(); l.type = .omni; l.color = UIColor(red: 1, green: 0.45, blue: 0.15, alpha: 1); l.intensity = 500; l.attenuationEndDistance = 3
            n.light = l
            n.runAction(.repeatForever(.sequence([.fadeOpacity(to: 0.7, duration: 1), .fadeOpacity(to: 1, duration: 1)])))
            stage.world.addChildNode(n); steam = n
        default:
            food.removeAction(forKey: "turn")
        }
    }

    // MARK: Things the cook can ask to see

    /// 0 is raw, 1 is deep golden.
    func brown(_ amount: Double) {
        let t = CGFloat(min(1, max(0, amount)))
        let tint = UIColor(red: 1 - 0.18 * t, green: 1 - 0.46 * t, blue: 1 - 0.78 * t, alpha: 1)
        food.childNodes.forEach { Models3D.repaint($0, multiply: tint) }
    }

    /// The sauce and everything in it leans the way the phone does.
    func tilt(_ lean: CGSize) {
        guard vessel == .pan || vessel == .pot || vessel == .bowl else { return }
        let x = Float(max(-1, min(1, lean.width))), z = Float(max(-1, min(1, lean.height)))
        SCNTransaction.begin(); SCNTransaction.animationDuration = 0.35
        food.position = SCNVector3(x * 0.18, 0, z * 0.14)
        food.eulerAngles.z = -x * 0.05; food.eulerAngles.x = z * 0.05
        SCNTransaction.commit()
    }

    /// Smoke, then the fix: lift it off, and move what's good into a clean pan.
    func rescue() {
        show(Move.all.first { $0.name == "Stir" } ?? move, in: .pan, now: [], before: food.childNodes.compactMap(\.name))
        steam?.removeFromParentNode()
        let smoke = SCNNode(); smoke.position = SCNVector3(0, 0.2, 0)
        let system = Stage.vapour(colour: UIColor(white: 0.18, alpha: 0.9), rate: 34, radius: 1.1)
        smoke.addParticleSystem(system); stage.world.addChildNode(smoke); steam = smoke
        brown(1)
        toolNode.runAction(.fadeOut(duration: 0.2))
        let burnt = vesselNode.childNodes.first
        let lift = SCNAction.moveBy(x: 0, y: 0.9, z: 0, duration: 0.5); lift.timingMode = .easeInEaseOut
        let away = SCNAction.group([.moveBy(x: -5, y: 0, z: -1.5, duration: 0.7), .fadeOut(duration: 0.7)]); away.timingMode = .easeIn
        Task { try? await Task.sleep(for: .seconds(1.6)); system.birthRate = 0 }
        burnt?.runAction(.sequence([.wait(duration: 1.4), lift, away]))
        let clean = Models3D.fitted("pan", width: 6.2)
        clean.position = SCNVector3(6, -0.3, 0); vesselNode.addChildNode(clean)
        let slide = SCNAction.move(to: SCNVector3(0.95, -0.3, 0), duration: 0.8); slide.timingMode = .easeOut
        clean.runAction(.sequence([.wait(duration: 2.4), slide]))
        // What isn't burnt jumps across and goes back to its own colour.
        for (i, group) in food.childNodes.enumerated() {
            group.runAction(.sequence([.wait(duration: 2.9 + Double(i) * 0.12), .moveBy(x: 0, y: 1.2, z: 0, duration: 0.25), .moveBy(x: 0, y: -1.2, z: 0, duration: 0.3)]))
        }
    }
}
