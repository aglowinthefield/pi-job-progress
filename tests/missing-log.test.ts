import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("a job whose log was deleted expires; a new one keeps waiting", async () => {
  const home = mkdtempSync(join(tmpdir(), "job-progress-"));
  process.env.HOME = home; // the extension keeps its store under ~/.pi
  const store = join(home, ".pi", "agent", "job-progress.json");
  mkdirSync(join(home, ".pi", "agent"), { recursive: true });
  const job = (id: string, ageMs: number) => ({
    id,
    label: id,
    logFile: join(home, "gone", `${id}.log`),
    pattern: String.raw`(\d+)`,
    total: 10,
    startedAt: Date.now() - ageMs,
  });
  writeFileSync(store, JSON.stringify([job("old", 11 * 60_000), job("new", 0)]));

  const handlers: Record<string, (e: unknown, ctx: unknown) => Promise<void>> = {};
  const widgets = new Map<string, string[] | undefined>();
  const ctx = { hasUI: true, ui: { setWidget: (k: string, v?: string[]) => widgets.set(k, v) } };
  const { default: extension } = await import("../src/extension.ts");
  extension({
    on: (event: string, fn: (e: unknown, ctx: unknown) => Promise<void>) => (handlers[event] = fn),
    registerTool: () => {},
    registerCommand: () => {},
  } as never);

  try {
    await handlers.session_start({}, ctx);
    assert.deepEqual(
      (JSON.parse(readFileSync(store, "utf8")) as { id: string }[]).map((j) => j.id),
      ["new"],
    );
    assert.equal(widgets.get("job-progress:old"), undefined);
    assert.match(widgets.get("job-progress:new")?.[0] ?? "", /^new: waiting for /);
  } finally {
    await handlers.session_shutdown({}, ctx);
    rmSync(home, { recursive: true, force: true });
  }
});
