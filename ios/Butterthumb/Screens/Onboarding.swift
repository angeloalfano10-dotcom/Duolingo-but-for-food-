import SwiftUI

/// Clear the table. The last plate is dinner.
struct Onboarding: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    @Environment(\.accessibilityReduceMotion) private var still
    @State private var step = 0
    @State private var away: Set<UUID> = []
    @State private var arrived = false
    @State private var pick: UUID?
    @State private var skipped = 0
    @State private var scanning = false
    @State private var spots: [UUID: CGPoint] = [:]

    private var starters: [Recipe] { store.recipes.filter(\.starter) }
    private var onTable: [Recipe] {
        if step == 5 { return starters.filter { $0.id == pick } }
        return starters.filter { !away.contains($0.id) && store.fits($0) }
    }
    private var best: (list: [Recipe], exact: Bool) { store.bestDinners(from: starters.filter { !away.contains($0.id) }) }
    private var left: String {
        let n = onTable.count
        return n == 0 ? "Nothing left on the table. Try changing an answer." : "\(n) \(n == 1 ? "dinner" : "dinners") left." + (n > 1 ? " Tap any you don't fancy." : "")
    }

    var body: some View {
        ZStack {
            Table()
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    if step > 0 {
                        Button { go(-1) } label: { Image(systemName: "chevron.left").font(.system(size: 20, weight: .semibold)).frame(width: 44, height: 44) }.accessibilityLabel("Back").padding(.leading, -14)
                    }
                    Spacer()
                    if step < 5 { Button("Skip") { finish(nil) }.font(.bold(17)).frame(minHeight: 44) }
                }
                .buttonStyle(.plain).frame(height: 44)
                VStack(alignment: .leading, spacing: 10) {
                    Text(heading).title(40)
                    Text(detail).say().contentTransition(.numericText())
                }
                .id(step).transition(.opacity)
                table.padding(.horizontal, -16)
                controls
            }
            .padding(.horizontal, 24).padding(.bottom, 10)
        }
        .foregroundStyle(Color.ink)
        .sheet(isPresented: $scanning) { FridgeScan { go(1) } }
        .sensoryFeedback(.impact(weight: .light), trigger: onTable.count)
        .sensoryFeedback(.success, trigger: step == 5)
        .onAppear { if !arrived { withAnimation(still ? nil : .default) { arrived = true } } }
    }

    private var heading: String {
        switch step {
        case 0: "What's for dinner?"
        case 1: "Anything you can't eat?"
        case 2: "What do you cook with?"
        case 3: "How long have you got?"
        case 4: "What's in the fridge?"
        default: store.recipe(pick)?.name ?? "Dinner"
        }
    }
    private var detail: String {
        switch step {
        case 0: return "Clear the table. The last plate is dinner."
        case 1...3: return left
        case 4: return "One photo, and you'll see the dinner you're closest to making."
        default:
            guard let r = store.recipe(pick) else { return "Nothing here is safe for you yet. Add a recipe you trust." }
            let gone = store.missing(r)
            return (best.exact ? "" : "Nothing fit every answer. This is the closest that's safe for you. ")
                + "\(Engine.time(r.minutes)), using the \(store.gearText(r)). "
                + (gone.isEmpty ? "You've got everything." : "You've got \(r.ingredients.count - gone.count) of \(r.ingredients.count) things" + (gone.count == 1 ? ", just get \(gone[0].name)." : "."))
        }
    }

    // MARK: The plates

    private var table: some View {
        GeometryReader { space in
            let dinners = onTable
            let size = plateSize(dinners.count, space.size)
            let places = pack(dinners.map(\.id), size: size, in: space.size)
            ForEach(Array(starters.enumerated()), id: \.element.id) { i, r in
                let here = places[r.id]
                let shown = here != nil && arrived
                Plate(recipe: r, size: 170, lifted: step == 5, turn: shown ? Double(i * 37 % 50 - 25) : (i.isMultiple(of: 2) ? 120 : -120))
                    .scaleEffect(shown ? size / 170 : 0.6)
                    .position(shown ? here! : CGPoint(x: i.isMultiple(of: 2) ? space.size.width + 160 : -160, y: spots[r.id]?.y ?? space.size.height * CGFloat(i % 5) / 5))
                    .animation(still ? nil : .spring(duration: 0.8, bounce: 0.18).delay(step == 0 ? Double(i) * 0.06 : 0), value: shown)
                    .animation(still ? nil : .spring(duration: 0.8, bounce: 0.18), value: places)
                    .onTapGesture { if (1...3).contains(step) { away.insert(r.id) } }
                    .accessibilityElement().accessibilityLabel(r.name).accessibilityHidden(!shown)
                    .accessibilityAddTraits((1...3).contains(step) ? .isButton : []).accessibilityHint((1...3).contains(step) ? "Takes it off the table" : "")
                    .accessibilityIdentifier("plate")
            }
            .onChange(of: places, initial: true) { old, _ in spots.merge(old) { $1 } }
        }
    }

    private func plateSize(_ n: Int, _ space: CGSize) -> CGFloat {
        guard n > 0 else { return 100 }
        let r = min(step == 5 ? 165 : 92, space.height / 2 - 6, sqrt(space.width * space.height * 0.6 / (Double(n) * .pi)))
        return max(30, r * 2)
    }

    /// Nudges the plates apart until none touch.
    private func pack(_ ids: [UUID], size: CGFloat, in space: CGSize) -> [UUID: CGPoint] {
        let n = ids.count, r = size / 2, w = space.width, h = space.height
        guard n > 0, w > 0, h > 0 else { return [:] }
        if n == 1 { return [ids[0]: CGPoint(x: w / 2, y: h / 2)] }
        let cols = max(1, Int((Double(n) * w / h).squareRoot().rounded())), rows = Int((Double(n) / Double(cols)).rounded(.up))
        var p = (0..<n).map { i -> CGPoint in
            let row = i / cols, inRow = row == rows - 1 ? n - row * cols : cols
            return CGPoint(x: w * (CGFloat(i % cols) + 0.5) / CGFloat(inRow), y: h * (CGFloat(row) + 0.5) / CGFloat(rows))
        }
        for _ in 0..<260 {
            var worst: CGFloat = 0
            for i in 0..<n {
                p[i].x += (w / 2 - p[i].x) * 0.004; p[i].y += (h / 2 - p[i].y) * 0.004
                for j in 0..<n where j != i {
                    var dx = p[i].x - p[j].x; let dy = p[i].y - p[j].y
                    var d = (dx * dx + dy * dy).squareRoot()
                    if d < 0.01 { d = 1; dx = 1 }
                    let over = size + 5 - d
                    if over > 0 {
                        worst = max(worst, over)
                        p[i].x += dx / d * over * 0.3; p[i].y += dy / d * over * 0.3
                        p[j].x -= dx / d * over * 0.3; p[j].y -= dy / d * over * 0.3
                    }
                }
                p[i].x = min(max(p[i].x, r + 4), w - r - 4); p[i].y = min(max(p[i].y, r + 2), h - r - 2)
            }
            if worst < 0.8 { break }
        }
        return Dictionary(uniqueKeysWithValues: zip(ids, p))
    }

    // MARK: Answers

    @ViewBuilder private var controls: some View {
        VStack(spacing: 14) {
            switch step {
            case 1:
                Flow { ForEach(Allergen.allCases, id: \.self) { a in Chip(text: a.rawValue, on: store.you.allergies.contains(a)) { store.toggle(a, for: store.you) } } }
                Button(store.you.allergies.isEmpty ? "I eat everything" : "Next") { go(1) }
            case 2:
                Flow { ForEach(Gear.allCases, id: \.self) { g in Chip(text: g.rawValue, on: store.gear.contains(g)) { store.gear.formSymmetricDifference([g]) } } }
                Button("Next") { go(1) }
            case 3:
                Flow { ForEach(TimeChoice.all, id: \.title) { t in Chip(text: t.title, on: store.maxMinutes == t.minutes) { store.maxMinutes = t.minutes } } }
                Button("Next") { go(1) }
            case 4:
                Button { go(1) } label: { Text("I'd rather go shopping").font(.bold(17)).foregroundStyle(Color.ink).frame(minHeight: 44) }.buttonStyle(.plain)
                Button("Take a photo") { scanning = true }
            case 5:
                if best.list.count > 1 {
                    Button { another() } label: { Text("Show me another").font(.bold(17)).foregroundStyle(Color.ink).frame(minHeight: 44) }.buttonStyle(.plain)
                }
                Button(pick == nil ? "Open Butterthumb" : "Make this tonight") { finish(pick) }
            default:
                Button("Start clearing") { go(1) }
            }
        }
        .buttonStyle(MainButton())
    }

    private func go(_ n: Int) {
        withAnimation(.easeInOut(duration: 0.35)) {
            step = min(5, max(0, step + n))
            if step == 5 { skipped = 0; pick = best.list.first?.id }
        }
    }
    private func another() { let l = best.list; skipped = (skipped + 1) % l.count; withAnimation { pick = l[skipped].id } }

    private func finish(_ id: UUID?) {
        // Tonight's time limit was for tonight's answer only.
        store.maxMinutes = nil
        store.commit(); store.rebuildDeck()
        if let id, let r = store.recipe(id) {
            store.setSaved(r, true); store.tonight = id; guide.path = [.recipe(id)]
        }
        store.onboarded = true
    }
}

struct TimeChoice {
    let title: String
    let minutes: Int?
    static let all = [TimeChoice(title: "30 min", minutes: 30), TimeChoice(title: "1 hour", minutes: 60), TimeChoice(title: "No rush", minutes: nil)]
}
