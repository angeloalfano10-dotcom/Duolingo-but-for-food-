import SwiftUI

/// The evening: cook, check the pan, then say how it went.
struct CookScreen: View {
    @Environment(Store.self) private var store
    @Environment(Guide.self) private var guide
    @Environment(CookSession.self) private var cook
    @Environment(\.accessibilityReduceMotion) private var still
    let recipe: Recipe
    @State private var eaten = false
    @State private var looking = false
    @State private var stopping = false
    @State private var gathering = false
    @State private var rescuing = false
    @AppStorage("learning") private var learning = false
    @State private var panel = CookStage.Panel.none
    @State private var measuring = false
    @State private var hands = HandsFree()
    @State private var heardAt = 0

    private var scale: Double { Double(max(1, cook.servings)) / Double(max(1, recipe.servings)) }
    private var last: Bool { cook.step >= recipe.steps.count - 1 }

    var body: some View {
        ZStack {
            Color.dusk.overlay { RadialGradient(colors: [Color(red: 0.36, green: 0.32, blue: 0.27), .clear], center: .topLeading, startRadius: 0, endRadius: 460) }.ignoresSafeArea()
            if eaten { AfterDinner(recipe: recipe) { cook.end(); guide.path = []; guide.place = .tonight; guide.cooking = nil }.transition(.opacity) }
            else { cooking.transition(.opacity) }
        }
        .foregroundStyle(.white).preferredColorScheme(.dark)
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false; Speaker.shared.stop(); hands.stop() }
        .sheet(isPresented: $measuring) { SizeSheet() }
        .onAppear { Tilt.shared.start() }
        .sensoryFeedback(.success, trigger: heardAt)
        .sheet(isPresented: $looking) { LookSheet(recipe: recipe, step: cook.step) }
        .sheet(isPresented: $gathering) { GatherSheet(recipe: recipe, scale: scale) }
        .sheet(isPresented: $rescuing) { RescueSheet() }
        .confirmationDialog("Stop cooking?", isPresented: $stopping, titleVisibility: .visible) {
            Button("Keep my place and close") { guide.cooking = nil }
            Button("Stop and clear the timers", role: .destructive) { cook.end(); guide.cooking = nil }
        }
    }

    private var cooking: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button { stopping = true } label: { Plate(recipe: recipe, size: 52) }.accessibilityLabel("Stop cooking")
                VStack(alignment: .leading, spacing: 1) { Text(recipe.name).font(.bold(17)).lineLimit(1); Text("Step \(cook.step + 1) of \(recipe.steps.count)").font(.plain(16)).opacity(0.8) }.accessibilityElement(children: .combine)
                Spacer()
                Button { speak() } label: { Image(systemName: "speaker.wave.2").font(.system(size: 20, weight: .medium)).frame(width: 48, height: 48) }.accessibilityLabel("Read this step aloud")
                Button { looking = true } label: { Image(systemName: "camera").font(.system(size: 21, weight: .medium)).frame(width: 48, height: 48) }.accessibilityLabel("Check the pan")
            }
            .buttonStyle(.press).padding(.horizontal, 22).padding(.top, 6)
            if recipe.steps.indices.contains(cook.step), !ProcessInfo.processInfo.arguments.contains("-noStage") {
                CookStage(recipe: recipe, step: cook.step, text: Engine.text(recipe.steps[cook.step], recipe.ingredients, scale: scale, metric: store.metric), panel: $panel)
                    .frame(maxHeight: 330).layoutPriority(1)
            }
            steps
            timers
            tools
            Button(last ? "Dinner's ready" : "Next") { withAnimation(still ? nil : .spring(duration: 0.55)) { if last { eaten = true } else { cook.step += 1 } } }
                .buttonStyle(MainButton(light: true)).padding(.horizontal, 20).padding(.bottom, 10)
        }
        .sensoryFeedback(.impact, trigger: cook.step)
    }

    private var steps: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    ForEach(Array(recipe.steps.enumerated()), id: \.element.id) { i, s in
                        let on = i == cook.step
                        VStack(alignment: .leading, spacing: 12) {
                            Button { withAnimation(still ? nil : .spring(duration: 0.55)) { cook.step = i } } label: {
                                Text(Engine.text(s, recipe.ingredients, scale: scale, metric: store.metric)).font(.bold(26, .title2)).tracking(-0.9).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                            }
                            .buttonStyle(.press).allowsHitTesting(!on)
                            if on, let m = s.minutes { if ProcessInfo.processInfo.arguments.contains("-noClock") { Button("timer") { cook.toggleTimer(step: i, minutes: m) }.accessibilityIdentifier("timer") } else { clock(i, s, m) } }
                            if on, learning, let idea = Basics.idea(for: s.text) { Text("\(Text(idea.title + ". ").font(.bold(16)))\(Text(idea.why).font(.plain(16)))").foregroundStyle(Color.glow).fixedSize(horizontal: false, vertical: true) }
                        }
                        .opacity(on ? 1 : 0.24).id(i)
                    }
                }
                .padding(.horizontal, 28).padding(.vertical, 22).padding(.bottom, 160)
            }
            .scrollIndicators(.hidden)
            .mask { LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.09), .init(color: .black, location: 0.8), .init(color: .clear, location: 1)], startPoint: .top, endPoint: .bottom) }
            .onAppear { scroll.scrollTo(cook.step, anchor: UnitPoint(x: 0, y: 0.12)) }
            .onChange(of: cook.step) { _, n in withAnimation(still ? nil : .spring(duration: 0.55)) { scroll.scrollTo(n, anchor: UnitPoint(x: 0, y: 0.12)) } }
        }
    }

    private var tools: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                tool(hands.on ? "hand.wave.fill" : "hand.wave", "Hands-free", on: hands.on) {
                    if hands.on { hands.stop() } else { Task { await hands.start(heard) ; if let p = hands.problem { store.message = p } } }
                }
                tool("sun.max", "How done?", on: panel == .doneness) { panel = panel == .doneness ? .none : .doneness }
                tool("ruler", "Cut sizes", on: false) { measuring = true }
                tool("flame", "It's burning", on: panel == .burning) { panel = panel == .burning ? .none : .burning }
                tool("square.grid.2x2", "Get things out", on: false) { gathering = true }
                tool("questionmark.circle", "Something wrong?", on: false) { rescuing = true }
            }
            .padding(.horizontal, 20)
        }
        .scrollIndicators(.hidden).padding(.bottom, 8)
        .overlay(alignment: .top) { if hands.on { Text(hands.listening && hands.watching ? "Say next, back or how long. Or wave." : hands.listening ? "Say next, back or how long." : "Wave across the top of the phone.").font(.plain(13)).opacity(0.75).offset(y: -18) } }
    }

    private func tool(_ icon: String, _ title: String, on: Bool, _ act: @escaping () -> Void) -> some View {
        Button(action: act) {
            HStack(spacing: 6) { Image(systemName: icon).font(.system(size: 14, weight: .semibold)); Text(title).font(.bold(15)) }
                .padding(.horizontal, 14).frame(minHeight: 44)
                .foregroundStyle(on ? Color.ink : .white)
                .background(on ? Color.glow : Color.white.opacity(0.12), in: .capsule)
        }
        .buttonStyle(.press).accessibilityAddTraits(on ? .isSelected : [])
    }

    private func heard(_ command: HandsFree.Command) {
        guard !eaten else { return }
        heardAt += 1
        switch command {
        case .next: if !last { withAnimation { cook.step += 1 } }
        case .back: if cook.step > 0 { withAnimation { cook.step -= 1 } }
        case .repeatStep: speak()
        case .startTimer:
            if recipe.steps.indices.contains(cook.step), let m = recipe.steps[cook.step].minutes { cook.toggleTimer(step: cook.step, minutes: m) }
        case .howLong:
            let left = cook.timers.map { t in "\(t.name), \(Engine.clock(t.remaining()))" }
            Speaker.shared.say(left.isEmpty ? "No timers running." : left.joined(separator: ". "))
        }
    }

    private func speak() {
        guard recipe.steps.indices.contains(cook.step) else { return }
        Speaker.shared.say(Engine.text(recipe.steps[cook.step], recipe.ingredients, scale: scale, metric: store.metric))
    }

    private func clock(_ i: Int, _ s: CookStep, _ m: Int) -> some View {
        Button { cook.toggleTimer(step: i, minutes: m) } label: {
            TimelineView(.periodic(from: .now, by: 0.5)) { t in
                let timer = cook.timer(for: i), left = timer?.remaining(at: t.date) ?? m * 60
                VStack(alignment: .leading, spacing: 4) {
                    Text(left == 0 ? "Done" : Engine.clock(left)).font(.bold(56, .largeTitle)).tracking(-2.6).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                    Text(timer == nil ? "Tap to start the timer" : left == 0 ? "Tap to start it again" : timer!.running ? meanwhile(s) : "Paused. Tap to carry on.").font(.plain(17.5)).opacity(0.8)
                }
                .frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }
        }
        .buttonStyle(.press).accessibilityHint("Starts or pauses the timer").accessibilityIdentifier("timer")
        .sensoryFeedback(.start, trigger: cook.timer(for: i)?.running == true)
    }
    private func meanwhile(_ s: CookStep) -> String {
        guard let m = s.meanwhile else { return "Tap to pause." }
        return store.gear.contains(.riceCooker) && m.contains("cook the rice") ? "Put the rice cooker on now." : m
    }

    @ViewBuilder private var timers: some View {
        let others = cook.timers.filter { $0.step != cook.step }
        if !others.isEmpty {
            TimelineView(.periodic(from: .now, by: 0.5)) { t in
                ScrollView(.horizontal) {
                    HStack(spacing: 18) {
                        ForEach(others) { x in
                            let left = x.remaining(at: t.date)
                            Button { withAnimation { cook.step = x.step } } label: { Text("\(x.name) \(left == 0 ? "done" : Engine.clock(left))").font(.bold(17)).monospacedDigit().foregroundStyle(Color.glow).frame(minHeight: 44) }.buttonStyle(.press)
                        }
                    }
                    .padding(.horizontal, 28)
                }
                .scrollIndicators(.hidden)
            }
            .frame(height: 48)
        }
    }
}

/// Tick things off as they come out of the cupboard.
struct GatherSheet: View {
    @Environment(Store.self) private var store
    @Environment(\.dismiss) private var dismiss
    let recipe: Recipe
    let scale: Double
    @State private var out: Set<String> = []

    var body: some View {
        VStack(spacing: 0) {
        CounterView(out: recipe.ingredients.filter { out.contains(label($0)) }.map(\.name))
            .frame(height: 280).background(Color.dusk)
        Sheet {
            Text("Get these out").title(31).padding(.bottom, 10)
            ForEach(recipe.ingredients) { i in
                let name = label(i)
                Button { out.formSymmetricDifference([name]) } label: { OptionRow(title: name, on: out.contains(name)) }.buttonStyle(.press)
            }
            Button("Back to cooking") { dismiss() }.buttonStyle(MainButton()).padding(.top, 16)
        }
        }
        .background(Color.paper)
        .preferredColorScheme(.light).presentationDetents([.large])
        .sensoryFeedback(.impact(weight: .medium), trigger: out.count)
    }

    private func label(_ i: Ingredient) -> String {
        [Engine.amount(i.amount, i.unit, scale: scale, metric: store.metric), i.name].filter { !$0.isEmpty }.joined(separator: " ")
    }
}

struct RescueSheet: View {
    @Environment(\.dismiss) private var dismiss
    @State private var open: String?
    private let fixes = [
        ("Too salty", "Add a splash of water, unsalted stock or cream, then a squeeze of lemon."),
        ("Catching or burnt", "Take it off the heat and move what isn't burnt to a clean pan. Don't scrape the dark bits in."),
        ("Sauce split", "Take it off the heat, add a spoonful of cold water and whisk gently until it comes back."),
        ("Too thin", "Simmer with the lid off for a few minutes, stirring often."),
        ("Too thick", "Stir in water a splash at a time."),
        ("Too spicy", "Add something creamy or a little sugar, or serve it with more rice or bread.")
    ]

    var body: some View {
        Sheet {
            Text("What's happened?").title(31).padding(.bottom, 10)
            ForEach(fixes, id: \.0) { problem, fix in
                Button { withAnimation(.easeOut(duration: 0.2)) { open = open == problem ? nil : problem } } label: { Text(problem).font(.bold(21)).frame(maxWidth: .infinity, minHeight: 50, alignment: .leading).contentShape(.rect) }.buttonStyle(.press)
                if open == problem { Text(fix).say(18).padding(.bottom, 12) }
            }
            Text("Check your allergies before adding anything new.").say(15).padding(.top, 10)
            Button("Back to cooking") { dismiss() }.buttonStyle(MainButton()).padding(.top, 14)
        }
        .preferredColorScheme(.light).presentationDetents([.medium, .large])
    }
}

struct LookSheet: View {
    @Environment(Store.self) private var store
    @Environment(Plus.self) private var plus
    @Environment(CookSession.self) private var cook
    @Environment(\.dismiss) private var dismiss
    let recipe: Recipe
    let step: Int
    @State private var photo: UIImage?
    @State private var verdict: PanVerdict?
    @State private var problem: String?
    @State private var working = false
    @State private var paying = false

    var body: some View {
        Sheet {
            if let photo { Image(uiImage: photo).resizable().scaledToFill().frame(maxWidth: .infinity).frame(height: 260).clipShape(.rect(cornerRadius: 22)).padding(.bottom, 16).accessibilityLabel("Your pan") }
            if working { Text("Looking…").title(40); ProgressView().frame(maxWidth: .infinity, minHeight: 90) }
            else if let v = verdict {
                Text(v.headline).title(44)
                Text(v.advice).say(20).padding(.top, 10)
                Text("This can't tell you if food is safe to eat. Cut meat or fish open to check.").say(16).padding(.top, 12)
                if v.extraMinutes > 0 { Button("Add \(v.extraMinutes) \(v.extraMinutes == 1 ? "minute" : "minutes")") { cook.add(minutes: v.extraMinutes, to: step); dismiss() }.buttonStyle(MainButton()).padding(.top, 20) }
                else { Button("Back to cooking") { dismiss() }.buttonStyle(MainButton()).padding(.top, 20) }
            } else {
                Text("Check the pan").title(31)
                Text(problem ?? "Hold your phone above it, away from the steam. You'll get a quick word on how it's going.").say(17).padding(.top, 6).padding(.bottom, 20)
                if !Intelligence.isReady { Button("Back to cooking") { dismiss() }.buttonStyle(MainButton()) }
                else if plus.canLook(store) {
                    PictureButtons(picked: read)
                    if !plus.active { Text("\(Plus.freeLooks - store.looksUsed) free checks left.").say(16).frame(maxWidth: .infinity) }
                } else {
                    Text("You've used your \(Plus.freeLooks) free checks.").say(17)
                    Button("See Butterthumb Plus") { paying = true }.buttonStyle(MainButton()).padding(.top, 12)
                }
            }
        }
        .preferredColorScheme(.light).presentationDetents(photo == nil ? [.medium, .large] : [.large])
        .sheet(isPresented: $paying) { PlusScreen() }
        .onAppear { if !Intelligence.isReady { problem = Intelligence.Problem.unavailable.errorDescription } }
    }
    private func read(_ data: Data) {
        guard let cg = Pictures.open(data) else { problem = "That photo didn't open. Try another."; return }
        photo = UIImage(cgImage: cg); working = true
        let text = Engine.text(recipe.steps[min(step, recipe.steps.count - 1)], recipe.ingredients, scale: 1, metric: store.metric)
        Task {
            do { verdict = try await Intelligence.look(at: cg, dish: recipe.name, step: text); store.looksUsed += 1 }
            catch { problem = (error as? Intelligence.Problem)?.errorDescription ?? "That didn't work. Try once more."; photo = nil }
            working = false
        }
    }
}

struct AfterDinner: View {
    @Environment(Store.self) private var store
    let recipe: Recipe
    var done: () -> Void
    @State private var ratings: [String: Int] = [:]
    @State private var feel: Set<Feel> = []
    @State private var note = ""
    @State private var photo: Data?
    @State private var placing = false

    private var said: Bool { !ratings.values.allSatisfy { $0 == 0 } || !feel.isEmpty || !note.isEmpty || photo != nil }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if let photo { Plate(recipe: recipe, photo: photo, photoID: "tonight", size: 200, lifted: true).frame(maxWidth: .infinity).padding(.vertical, 18) }
                else { PlateStage(ingredients: recipe.ingredients.map(\.name)).frame(height: 250) }
                if ARPlate.works {
                    Button { placing = true } label: { Text("See it on your table").font(.bold(17)).frame(maxWidth: .infinity, minHeight: 44) }.buttonStyle(.press).padding(.bottom, 8)
                }
                Text("How was it?").title(43).padding(.bottom, 8)
                ForEach(store.eating) { p in
                    HStack { if store.eating.count > 1 { Text(p.name).font(.bold(18)).lineLimit(1); Spacer(minLength: 6) }; Plates(who: p.name, count: ratings[p.name] ?? 0, size: 36, dark: true) { ratings[p.name] = $0 } }.frame(minHeight: 50)
                }
                Flow(gap: 18) {
                    ForEach(Feel.allCases, id: \.self) { f in
                        Button { pick(f) } label: { Text(f.rawValue).font(.bold(18)).opacity(feel.contains(f) ? 1 : 0.55).frame(minHeight: 46) }.buttonStyle(.press).accessibilityAddTraits(feel.contains(f) ? .isSelected : [])
                    }
                }
                TextField("Or say it your way", text: $note, prompt: Text("Or say it your way").foregroundStyle(.white.opacity(0.75)), axis: .vertical).font(.plain(18)).lineLimit(1...4).padding(15).background(.white.opacity(0.12), in: .rect(cornerRadius: 17))
                if !feel.isEmpty {
                    Text(Engine.learn(feel, recipe.ingredients, recipe.steps, metric: store.metric).said).font(.plain(19)).foregroundStyle(Color.glow).padding(.top, 14)
                }
                Text(photo == nil ? "Take tonight's photo" : "Photo added").font(.bold(19)).padding(.top, 20)
                Text("It goes in your calendar.").font(.plain(16)).opacity(0.75).padding(.bottom, 12)
                PictureButtons(quiet: true) { photo = Pictures.shrink($0) }
            }
            .padding(.horizontal, 28).padding(.bottom, 20)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.interactively).fadeBottom()
        .safeAreaInset(edge: .bottom) {
            Button(said ? "Remember that" : "Skip") {
                store.finish(recipe, ratings: ratings.filter { $0.value > 0 }, feel: feel, note: note, photo: photo, learn: true)
                withAnimation { store.message = said ? "Saved. Next time will be better." : "It's in your calendar." }
                done()
            }
            .buttonStyle(MainButton(light: true)).padding(.horizontal, 20).padding(.bottom, 10)
        }
        .sensoryFeedback(.selection, trigger: ratings)
        .fullScreenCover(isPresented: $placing) { ARPlateScreen(ingredients: recipe.ingredients.map(\.name)) }
    }
    private func pick(_ f: Feel) {
        if f == .perfect { feel = feel.contains(f) ? [] : [f] } else { feel.remove(.perfect); feel.formSymmetricDifference([f]) }
    }
}
