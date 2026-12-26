import StoreKit
import SwiftUI

struct CalendarScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    @State private var month = Date.now
    private let cal = Calendar.current

    private var days: [Date?] {
        guard let span = cal.dateInterval(of: .month, for: month), let count = cal.range(of: .day, in: .month, for: month)?.count else { return [] }
        let lead = (cal.component(.weekday, from: span.start) - cal.firstWeekday + 7) % 7
        return Array(repeating: nil, count: lead) + (0..<count).map { cal.date(byAdding: .day, value: $0, to: span.start) }
    }
    private var letters: [String] { let s = cal.veryShortStandaloneWeekdaySymbols, f = cal.firstWeekday - 1; return Array(s[f...] + s[..<f]) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text(month, format: .dateTime.month(.wide)).title()
                    Spacer()
                    Button { shift(-1) } label: { Image(systemName: "chevron.left").frame(width: 44, height: 44) }.accessibilityLabel("Month before")
                    Button { shift(1) } label: { Image(systemName: "chevron.right").frame(width: 44, height: 44) }.accessibilityLabel("Month after")
                }
                .buttonStyle(.press).font(.system(size: 18, weight: .semibold))
                let n = store.logs.count { cal.isDate($0.date, equalTo: month, toGranularity: .month) }
                Text("\(n) \(n == 1 ? "dinner" : "dinners") cooked. Faded ones are planned.").say().padding(.top, 6).padding(.bottom, 16)
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 0), count: 7), spacing: 9) {
                    ForEach(Array(letters.enumerated()), id: \.offset) { Text($1).font(.plain(14)).foregroundStyle(Color.softInk).accessibilityHidden(true) }
                    ForEach(Array(days.enumerated()), id: \.offset) { _, d in if let d { day(d) } else { Color.clear.frame(height: 46) } }
                }
                Button { guide.path.append(.table) } label: { OptionRow(icon: "table.furniture", title: "Your table", detail: "Every dinner you've cooked, in 3D.") }.buttonStyle(.press).padding(.top, 22)
                Button { guide.path.append(.plan) } label: { OptionRow(icon: "timer", title: "Cook several things at once", detail: "Timed to be ready together.") }.buttonStyle(.press)
                let top = store.recipes.map { ($0, store.timesMade($0)) }.filter { $0.1 > 0 }.sorted { $0.1 > $1.1 }.prefix(3).map(\.0)
                if !top.isEmpty {
                    Text("You keep making").heading().padding(.top, 26)
                    ForEach(top) { r in Button { guide.path.append(.recipe(r.id)) } label: { RecipeRow(recipe: r).matchedTransitionSource(id: r.id, in: zoom) }.buttonStyle(.press) }
                    Button { guide.path.append(.dinners) } label: { OptionRow(icon: "circle.grid.2x2", title: store.logs.count == 1 ? "See your 1 dinner" : "See all \(store.logs.count) dinners") }.buttonStyle(.press)
                } else { Text("Cook something and it shows up here.").say().padding(.top, 26) }
            }
            .padding(.horizontal, 24).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).background { Table() }.foregroundStyle(Color.ink)
    }
    private func shift(_ n: Int) { withAnimation { month = cal.date(byAdding: .month, value: n, to: month) ?? month } }
    @ViewBuilder private func day(_ d: Date) -> some View {
        let log = store.logs.first { cal.isDate($0.date, inSameDayAs: d) }, plan = store.plans.first { cal.isDate($0.date, inSameDayAs: d) }
        if let id = log?.recipeID ?? plan?.recipeID, store.recipe(id) != nil {
            Button { guide.path.append(.recipe(id)) } label: { DayPlate(day: d, size: 44) }.buttonStyle(.press)
                .contextMenu { if log == nil, let plan { Button("Remove from plan", role: .destructive) { store.unplan(plan) } } }
        } else { DayPlate(day: d, size: 44) }
    }
}

/// Every dinner on one table. Bigger plates are the ones you keep making.
struct DinnersScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    let zoom: Namespace.ID
    var body: some View {
        let all = store.recipes.map { ($0, store.timesMade($0)) }.filter { $0.1 > 0 }.sorted { $0.1 > $1.1 }
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text(store.logs.count == 1 ? "1 dinner" : "\(store.logs.count) dinners").title()
                Text("Bigger plates are the ones you keep making.").say().padding(.top, 8).padding(.bottom, 20)
                Flow(gap: 14) {
                    ForEach(all, id: \.0.id) { r, n in
                        let size = min(170, 74 + sqrt(Double(n)) * 24)
                        Button { guide.path.append(.recipe(r.id)) } label: {
                            VStack(spacing: 6) { Plate(recipe: r, size: size).matchedTransitionSource(id: r.id, in: zoom) { $0.clipShape(RoundedRectangle(cornerRadius: size / 2)) }; Text(r.name).font(.plain(14)).lineLimit(1); Text(n == 1 ? "Once" : "\(n) times").font(.plain(13)).foregroundStyle(Color.softInk) }.frame(width: max(size, 96))
                        }
                        .buttonStyle(.press).accessibilityElement(children: .combine)
                    }
                }
            }
            .padding(.horizontal, 24).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).background { Table() }.foregroundStyle(Color.ink)
    }
}

struct PeopleScreen: View {
    @Environment(Store.self) private var store
    @State private var editing: UUID?
    @State private var name = ""
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text("Who's eating?").say(20).padding(.bottom, 4)
                ForEach(store.people) { p in
                    Button { withAnimation(.easeOut(duration: 0.2)) { store.toggleEating(p) } } label: { Text(p.name).title(44).opacity(p.eating ? 1 : 0.42).frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect) }
                        .buttonStyle(.press).padding(.top, 10).accessibilityAddTraits(p.eating ? .isSelected : [])
                    Button { withAnimation { editing = editing == p.id ? nil : p.id } } label: {
                        Text("\(Text(p.allergies.isEmpty ? "No allergies. " : "Can't have \(Engine.list(p.allergies.map { $0.rawValue.lowercased() }.sorted())). ").font(.plain(17)))\(Text(editing == p.id ? "Done" : "Change").font(.bold(17)))").frame(minHeight: 44)
                    }
                    .buttonStyle(.press)
                    if editing == p.id {
                        Flow { ForEach(Allergen.allCases, id: \.self) { a in Chip(text: a.rawValue, on: p.allergies.contains(a)) { store.toggle(a, for: p) } } }.padding(.vertical, 6)
                        WontEat(person: p)
                        if !p.isYou { Button("Remove \(p.name)", role: .destructive) { withAnimation { store.delete(p) } }.font(.bold(17)).foregroundStyle(Color.alarm).frame(minHeight: 44).buttonStyle(.press) }
                    }
                }
                Field(icon: "plus", prompt: "Add someone", text: $name) { store.addPerson(name); editing = store.people.last?.id; name = "" }.submitLabel(.done).padding(.top, 20)
                Text("Tonight never suggests a dinner that clashes with who's eating.").say(16).padding(.top, 14)
            }
            .padding(.horizontal, 28).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively).background { Table() }.foregroundStyle(Color.ink).sensoryFeedback(.selection, trigger: store.eating.count)
    }
}

private struct WontEat: View {
    @Environment(Store.self) private var store
    let person: Person
    @State private var text = ""
    var body: some View {
        TextField("Won't eat", text: $text, prompt: Text("Won't eat, like mushrooms, olives"), axis: .vertical)
            .font(.plain(18)).padding(15).background(.white.opacity(0.55), in: .rect(cornerRadius: 17)).padding(.vertical, 6)
            .onAppear { text = person.dislikes.joined(separator: ", ") }
            .onChange(of: text) { store.setDislikes(text, for: person) }
    }
}

struct SettingsScreen: View {
    @Environment(Store.self) private var store
    @Environment(Plus.self) private var plus
    @Environment(Guide.self) private var guide
    @State private var paying = false
    @State private var erasing = false
    @State private var managing = false
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 2) {
                Text("Settings").title().padding(.bottom, 14)
                Button { if plus.active { managing = true } else { paying = true } } label: { OptionRow(icon: "star", title: "Butterthumb Plus", detail: plus.active ? "You have it. Thank you." : "Unlimited pan checks.") }
                Button { guide.path.append(.people) } label: { OptionRow(icon: "person.2", title: "People and allergies", detail: Engine.list(store.people.map(\.name))) }
                Button { store.metric.toggle() } label: { OptionRow(icon: "scalemass", title: "Measurements", detail: store.metric ? "Grams and millilitres" : "Cups and ounces") }
                ShareLink(item: export, preview: SharePreview("My Butterthumb recipes")) { OptionRow(icon: "square.and.arrow.up", title: "Export my recipes", detail: "A plain text file. It's always free.") }
                Button { guide.path = []; store.onboarded = false } label: { OptionRow(icon: "arrow.counterclockwise", title: "Clear the table again", detail: "Replays the first run. Nothing is deleted.") }
                Text("Privacy").heading().padding(.top, 26)
                Text("Your recipes, photos and allergies stay on this iPhone. Butterthumb has no account and no tracking. Opening a link you paste contacts that website.").say(17).padding(.top, 6)
                Button { erasing = true } label: { OptionRow(icon: "trash", title: "Erase everything") }.padding(.top, 16)
                Text("Geist font by Vercel, under the Open Font License. Starter photos from Unsplash.").say(15).padding(.top, 20)
            }
            .buttonStyle(.press).padding(.horizontal, 24).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).background { Table() }.foregroundStyle(Color.ink)
        .sheet(isPresented: $paying) { PlusScreen() }
        .manageSubscriptionsSheet(isPresented: $managing)
        .confirmationDialog("Erase every recipe, photo and dinner? You can't undo this.", isPresented: $erasing, titleVisibility: .visible) {
            Button("Erase everything", role: .destructive) { guide.path = []; CookSession.shared.end(); store.eraseEverything() }
        }
    }
    private var export: String {
        store.saved.map { r in
            r.name + "\nFor \(r.servings). \(Engine.time(r.minutes)).\n" + r.ingredients.map { "- " + [Engine.amount($0.amount, $0.unit, scale: 1, metric: store.metric), $0.name].filter { !$0.isEmpty }.joined(separator: " ") }.joined(separator: "\n")
                + "\n" + r.steps.enumerated().map { "\($0 + 1). \(Engine.text($1, r.ingredients, scale: 1, metric: store.metric))" }.joined(separator: "\n")
        }.joined(separator: "\n\n---\n\n")
    }
}

struct PlusScreen: View {
    @Environment(Plus.self) private var plus
    @Environment(\.dismiss) private var dismiss
    @State private var ready: Bool?
    var body: some View {
        Group {
            if ready == true { shop }
            else {
                Sheet {
                    pitch
                    if ready == nil { ProgressView().frame(maxWidth: .infinity, minHeight: 90) }
                    else {
                        Text("The App Store isn't answering right now, so you can't subscribe yet. Everything else still works.").say(17).padding(.top, 20)
                        Button("Try again") { Task { await look() } }.buttonStyle(MainButton()).padding(.top, 18)
                    }
                }
            }
        }
        .preferredColorScheme(.light)
        .task { await look() }
    }
    private func look() async {
        ready = nil
        let found = (try? await Product.products(for: Plus.products)) ?? []
        ready = !found.isEmpty
    }
    private var pitch: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Check the pan any time").title(38)
            point("As many looks as you need", "A quick word on how it's going, whenever you want one.")
            point("Yours either way", "If you stop paying, your recipes and photos stay open.")
        }
        .foregroundStyle(Color.ink).frame(maxWidth: .infinity, alignment: .leading)
    }
    private var shop: some View {
        SubscriptionStoreView(productIDs: Plus.products) {
            pitch.padding(24)
            .containerBackground(Color.paper, for: .subscriptionStore)
        }
        .subscriptionStoreButtonLabel(.multiline).storeButton(.visible, for: .restorePurchases).tint(Color.ink)
        .onInAppPurchaseCompletion { _, result in
            if case .success(.success) = result { await plus.refresh(); if plus.active { dismiss() } }
        }
    }
    private func point(_ a: String, _ b: String) -> some View { VStack(alignment: .leading, spacing: 2) { Text(a).font(.bold(19)); Text(b).font(.plain(17)).foregroundStyle(Color.softInk) }.accessibilityElement(children: .combine) }
}

#if DEBUG
/// Pretend history, only for tests and screenshots. It isn't in the App Store build.
enum Sample {
    static func fill(_ s: Store) {
        func id(_ art: String) -> Recipe { s.recipes.first { $0.art == "dish-" + art }! }
        s.addPerson("Sam"); s.addPerson("Nan")
        if let nan = s.people.first(where: { $0.name == "Nan" }) { s.toggle(.nuts, for: nan) }
        for (i, a) in ["salm", "ram", "thai", "salm", "kat", "sea", "rain", "salm", "ram", "chil", "soup", "thai", "salm"].enumerated() {
            let log = CookLog(recipeID: id(a).id, recipeName: id(a).name, date: Calendar.current.date(byAdding: .day, value: -(i * 2 + 6), to: .now)!)
            log.ratings = ["You": 4 + i % 2, "Sam": 5 - i % 2]
            s.context.insert(log); id(a).saved = true
        }
        s.newList("Date night", with: id("sea")); s.toggle(id("salm"), in: s.lists[0]); s.toggle(id("kat"), in: s.lists[0])
        s.newList("Under 30 minutes", with: id("salad")); s.toggle(id("thai"), in: s.lists[0]); s.toggle(id("sea"), in: s.lists[0])
        for (n, d) in [("Red cabbage", 2), ("Avocados", 2), ("Spinach", 5), ("Cream", 6), ("Limes", 9)] { s.stock(n, days: d) }
        s.commit(); s.plan(id("ram"), on: Calendar.current.date(byAdding: .day, value: 1, to: .now)!)
        s.addToShop("Washing up liquid"); s.shopFor(id("ram"), servings: 3)
        s.onboarded = true; s.rebuildDeck(); s.tonight = id("salm").id
    }
}
#endif
