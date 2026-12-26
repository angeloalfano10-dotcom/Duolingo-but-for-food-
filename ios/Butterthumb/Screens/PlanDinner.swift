import SwiftUI

/// Pick a few dishes and get one set of instructions that finishes them together.
struct PlanDinnerScreen: View {
    @Environment(Store.self) private var store
    @State private var picked: [UUID] = []
    @State private var eat = Calendar.current.date(bySettingHour: 19, minute: 0, second: 0, of: .now) ?? .now
    @State private var done: Set<Int> = []

    private var chosen: [Recipe] { picked.compactMap(store.recipe) }
    private var plan: (total: Int, jobs: [DinnerPlan.Job]) {
        DinnerPlan.line(up: chosen.map { r in
            let known = r.steps.reduce(0) { $0 + ($1.minutes ?? 0) }
            // Steps without a time share what's left of the recipe's total.
            let untimed = r.steps.count { $0.minutes == nil }
            let each = untimed > 0 ? max(2, (r.minutes - known) / untimed) : 0
            return DinnerPlan.Dish(name: r.name, steps: r.steps.map { (Engine.text($0, r.ingredients, scale: 1, metric: store.metric), $0.minutes ?? each) })
        })
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                Text("All at once").title()
                Text("Choose up to four dishes. They'll be ready at the same moment.").say().padding(.top, 8).padding(.bottom, 16)
                Flow {
                    ForEach(store.deck.compactMap(store.recipe).prefix(16)) { r in
                        Chip(text: r.name, on: picked.contains(r.id)) {
                            if let i = picked.firstIndex(of: r.id) { picked.remove(at: i) } else if picked.count < 4 { picked.append(r.id) }
                            done = []
                        }
                    }
                }
                if picked.count > 1 {
                    let plan = plan, start = eat.addingTimeInterval(Double(-plan.total * 60))
                    DatePicker("Eat at", selection: $eat, displayedComponents: .hourAndMinute).font(.bold(19)).padding(.top, 22)
                    Text("Start at \(start.formatted(date: .omitted, time: .shortened)). \(Engine.time(plan.total)) in all.").font(.bold(22)).tracking(-0.7).padding(.vertical, 12)
                    ForEach(Array(plan.jobs.enumerated()), id: \.offset) { i, job in
                        Button { done.formSymmetricDifference([i]) } label: {
                            HStack(alignment: .firstTextBaseline, spacing: 14) {
                                Text(start.addingTimeInterval(Double(job.at * 60)), format: .dateTime.hour().minute()).font(.bold(16)).monospacedDigit().frame(width: 62, alignment: .leading)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text(job.dish).font(.plain(14)).foregroundStyle(Color.hot)
                                    Text(job.text).font(.plain(17)).strikethrough(done.contains(i)).multilineTextAlignment(.leading)
                                }
                                Spacer(minLength: 0)
                            }
                            .opacity(done.contains(i) ? 0.45 : 1).padding(.vertical, 10).contentShape(.rect)
                        }
                        .buttonStyle(.press).accessibilityAddTraits(done.contains(i) ? .isSelected : [])
                    }
                }
            }
            .padding(.horizontal, 24).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).background { Table() }.foregroundStyle(Color.ink)
        .sensoryFeedback(.selection, trigger: picked)
        .sensoryFeedback(.success, trigger: done.count)
    }
}
