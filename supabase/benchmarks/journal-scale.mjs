import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, statSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const root = resolve(process.argv[2] ?? '.');
const { offlineData, sqliteJournalStore } = await import(pathToFileURL(join(root, 'app/src/data/offline.ts')).href);
const percent = (values, p) => values[Math.ceil(values.length * p) - 1];
for (const count of [50, 500, 2500]) {
  const dir = mkdtempSync(join(process.env.BENCH_TMP ?? process.cwd(), '.journal-bench-'));
  const path = join(dir, 'journal.db');
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; PRAGMA synchronous=FULL');
  try {
    const store = await sqliteJournalStore({
      execAsync: async (sql) => db.exec(sql),
      getFirstAsync: async (sql, ...args) => db.prepare(sql).get(...args) ?? null,
      getAllAsync: async (sql, ...args) => db.prepare(sql).all(...args),
      runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
    });
    const scope = JSON.stringify(['actor', 'home']);
    const ids = Array.from({ length: count }, (_, i) => 'dish-' + i);
    await store.write(scope, 0, {
      queue: [], receipts: {}, history: {},
      dishes: Object.fromEntries(ids.map((id) => [id, {
        dish: { id, name: 'Supper', householdId: 'home', timesMade: 5 },
        version: { id, dishId: id, number: 1, ingredients: Array.from({ length: 12 }, (_, j) =>
          ({ id: 'ing-' + j, name: 'Ingredient ' + j, quantity: 35, unit: 'g', estimated: false })),
        steps: Array.from({ length: 8 }, (_, j) => ({ id: 'step-' + j, text: 'Brown the ingredients, stirring often. '.repeat(3) })) },
      }])),
    });
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const data = offlineData({ store, actor: 'actor', household: 'home', api: {}, remote: {}, online: () => false,
      newId: () => crypto.randomUUID() });
    const times = [];
    let maxHeap = process.memoryUsage().heapUsed;
    for (let i = 0; i < 40; i++) {
      const start = performance.now();
      await data.api.saveCook({ title: 'Cooked supper', cookedAt: '2026-12-27T18:00:00Z', eaterIds: [] });
      times.push(performance.now() - start);
      maxHeap = Math.max(maxHeap, process.memoryUsage().heapUsed);
    }
    const total = times.reduce((sum, ms) => sum + ms, 0);
    times.sort((a, b) => a - b);
    console.log(JSON.stringify({ dishes: count, median_ms: percent(times, .5), p95_ms: percent(times, .95),
      operations_per_second: 40_000 / total, wal_bytes: statSync(path + '-wal').size, max_heap_bytes: maxHeap }));
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
}
