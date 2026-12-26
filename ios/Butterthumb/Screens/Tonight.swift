import SwiftUI

/// Swipe the table round. The plate in front is dinner.
struct TonightScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    @Environment(\.accessibilityReduceMotion) private var still
    let zoom: Namespace.ID
    @State private var drag: CGFloat = 0
    @State private var spinning = false
    @State private var choosingTime = false
    @AppStorage("knowsSwipe") private var knowsSwipe = false

    private var deck: [Recipe] { store.deck.compactMap(store.recipe) }
    private var index: Int { deck.firstIndex { $0.id == store.tonight } ?? 0 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let r = deck.indices.contains(index) ? deck[index] : nil {
                VStack(alignment: .leading, spacing: 10) {
                    Text(r.name).title(r.name.count > 13 ? 41 : 50)
                    sentence(r)
                }
                .padding(.horizontal, 24).padding(.top, 8).opacity(drag == 0 ? 1 : 0.3)
                .animation(.easeOut(duration: 0.18), value: drag == 0)
                table
                week
                buttons(r)
            } else { nothing }
        }
        .sheet(isPresented: $choosingTime) {
            Sheet {
                Text("How long tonight?").title(31).padding(.bottom, 10)
                ForEach(TimeChoice.all, id: \.title) { t in
                    Button { store.lazy = false; store.maxMinutes = t.minutes; choosingTime = false } label: { OptionRow(title: t.title, on: !store.lazy && store.maxMinutes == t.minutes) }.buttonStyle(.plain)
                }
                Button { store.maxMinutes = nil; store.lazy = true; choosingTime = false } label: { OptionRow(title: "Can't be bothered", detail: "Half an hour at most, and not much to buy or chop.", on: store.lazy) }.buttonStyle(.plain)
            }
            .presentationDetents([.height(390), .large])
        }
        .task { if !knowsSwipe, deck.count > 1 { try? await Task.sleep(for: .seconds(1.2)); withAnimation { store.message = "Swipe the plate for another dinner." }; knowsSwipe = true } }
    }

    private func sentence(_ r: Recipe) -> some View {
        let gone = store.missing(r)
        return VStack(alignment: .leading, spacing: 0) {
            Flow(gap: 0) {
                word(store.lazy ? "An easy " + Engine.time(r.minutes) : Engine.time(r.minutes), "Change how long you've got") { choosingTime = true }
                Text(" for ").say(19)
                word(store.eatingNames, "Change who's eating") { guide.path.append(.people) }
            }
            if gone.isEmpty { Text("You've got everything.").say(19) }
            else {
                Flow(gap: 0) {
                    Text("You need ").say(19)
                    word(gone[0].name.replacingOccurrences(of: "thumb of ", with: "") + (gone.count > 1 ? " and \(gone.count - 1) more" : ""), "Adds them to your shopping list") {
                        let n = store.shopFor(r, servings: max(1, store.eating.count))
                        guide.openShopping()
                        withAnimation { store.message = n == 0 ? "It's all on your list already." : "\(n) added for \(r.name.lowercased())." }
                    }
                }
            }
        }
    }
    private func word(_ t: String, _ hint: String, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Text(t).font(.bold(19)).tracking(-0.4).underline(true, pattern: .dot, color: .ink.opacity(0.45)).multilineTextAlignment(.leading).contentShape(.rect.inset(by: -9)) }
            .buttonStyle(.plain).accessibilityHint(hint)
    }

    private var table: some View {
        GeometryReader { space in
            let w = space.size.width, size: CGFloat = min(320, space.size.height - 26, w * 0.8)
            ZStack {
                ForEach(Array(deck.enumerated()), id: \.element.id) { i, r in
                    let turn: CGFloat = offset(i) + drag / 310
                    if abs(turn) < 2.4 { plate(r, i, turn: turn, size: size, in: space.size) }
                }
            }
            .frame(width: w, height: space.size.height).contentShape(.rect)
            .gesture(DragGesture(minimumDistance: 12).onChanged { drag = $0.translation.width }.onEnded { v in
                let n = abs(v.predictedEndTranslation.width) > 110 ? (v.predictedEndTranslation.width < 0 ? 1 : -1) : 0
                withAnimation(.spring(duration: 0.7, bounce: 0.2)) { drag = 0; turn(n) }
            })
        }
        .sensoryFeedback(.impact(weight: .light), trigger: store.tonight)
        .accessibilityElement().accessibilityLabel("Dinner for tonight").accessibilityValue(deck.isEmpty ? "" : deck[index].name)
        .accessibilityAdjustableAction { turn($0 == .increment ? 1 : -1) }
    }

    /// Every plate sits on one big circle below the screen.
    private func plate(_ r: Recipe, _ i: Int, turn: CGFloat, size: CGFloat, in space: CGSize) -> some View {
        let radius: CGFloat = 960
        let angle: CGFloat = turn * 18.5 * .pi / 180
        let spot = CGPoint(x: space.width / 2 + radius * sin(angle), y: space.height / 2 + radius * (1 - cos(angle)))
        return Plate(recipe: r, size: size, lifted: true, turn: Double(turn) * 46)
            .scaleEffect(1 - min(1, abs(turn)) * 0.1)
            .matchedTransitionSource(id: r.id, in: zoom) { $0.clipShape(RoundedRectangle(cornerRadius: size / 2)) }
            .position(spot)
            .onTapGesture { if i == index { open(r) } else { withAnimation(.spring(duration: 0.7, bounce: 0.2)) { store.tonight = r.id } } }
            .accessibilityHidden(true)
    }

    /// Shortest way round the table.
    private func offset(_ i: Int) -> CGFloat {
        let n = deck.count
        var a = i - index
        if n > 2 { if a > n / 2 { a -= n } else if a < -(n / 2) { a += n } }
        return CGFloat(a)
    }
    private func turn(_ n: Int) { guard !deck.isEmpty, n != 0 else { return }; store.tonight = deck[(index + n + deck.count) % deck.count].id }
    private func open(_ r: Recipe) { guide.path.append(.recipe(r.id)) }

    private func surprise() {
        guard deck.count > 1 else { withAnimation { store.message = "Only one dinner fits tonight." }; return }
        if still { store.tonight = deck.filter { $0.id != store.tonight }.randomElement()?.id; return }
        spinning = true
        Task {
            let n = Int.random(in: 7...12)
            for i in 0..<n {
                withAnimation(.spring(duration: 0.3, bounce: 0.1)) { turn(1) }
                try? await Task.sleep(for: .milliseconds(90 + i * i * 3))
            }
            if n % deck.count == 0 { withAnimation(.spring(duration: 0.5)) { turn(1) } }
            spinning = false
        }
    }

    private var week: some View {
        let cal = Calendar.current, start = cal.dateInterval(of: .weekOfYear, for: .now)?.start ?? .now
        return Button { guide.path.append(.calendar) } label: {
            HStack(spacing: 0) {
                ForEach(0..<7, id: \.self) { n in
                    let day = cal.date(byAdding: .day, value: n, to: start)!
                    VStack(spacing: 4) {
                        Text(day, format: .dateTime.weekday(.narrow)).font(.plain(13)).foregroundStyle(Color.softInk)
                        DayPlate(day: day, size: 40)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain).padding(.horizontal, 20).padding(.bottom, 14)
        .accessibilityLabel("Open your calendar")
    }

    private func buttons(_ r: Recipe) -> some View {
        HStack(spacing: 10) {
            Button("Make this") { open(r) }
            Button { surprise() } label: { Image(systemName: "dice").font(.system(size: 24, weight: .medium)) }.frame(width: 68).accessibilityLabel("Surprise me")
        }
        .buttonStyle(MainButton()).disabled(spinning).padding(.horizontal, 20).padding(.bottom, 10)
    }

    private var nothing: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Nothing fits tonight").title(41)
            Text("Change one of these, or add a recipe that works for everyone.").say()
            Button { choosingTime = true } label: { OptionRow(icon: "clock", title: "How long you've got", detail: store.maxMinutes.map(Engine.time) ?? "No rush") }
            Button { guide.path.append(.people) } label: { OptionRow(icon: "person.2", title: "Who's eating", detail: Engine.capitalised(store.eatingNames)) }
            Button { guide.place = .kitchen; guide.shopping = false } label: { OptionRow(icon: "stove", title: "What you cook with", detail: Engine.list(store.gear.map(\.rawValue).sorted())) }
            Spacer()
        }
        .buttonStyle(.plain).padding(.horizontal, 24).padding(.top, 8)
    }
}

/// A day with the dinner you cooked, or the one you planned.
struct DayPlate: View {
    @Environment(Store.self) private var store
    let day: Date
    var size: CGFloat
    var body: some View {
        let cal = Calendar.current
        let log = store.logs.first { cal.isDate($0.date, inSameDayAs: day) }
        let plan = store.plans.first { cal.isDate($0.date, inSameDayAs: day) }
        Group {
            if let log { Plate(recipe: store.recipe(log.recipeID), photo: log.photo, photoID: log.id.uuidString, size: size) }
            else if let plan, let r = store.recipe(plan.recipeID) { Plate(recipe: r, size: size).opacity(0.55) }
            else {
                Text(day, format: .dateTime.day()).font(cal.isDateInToday(day) ? .bold(16) : .plain(16)).frame(width: size, height: size)
                    .overlay { if cal.isDateInToday(day) { Circle().strokeBorder(Color.ink, lineWidth: 2) } }
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(day.formatted(.dateTime.day().month(.wide)) + (log.map { ", \($0.recipeName)" } ?? plan.flatMap { store.recipe($0.recipeID) }.map { ", \($0.name) planned" } ?? ""))
    }
}
