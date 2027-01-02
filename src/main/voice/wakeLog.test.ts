import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWakeLog } from "./wakeLog";

/**
 * The record the wake phrase is tuned from (docs/view.md, "The wake phrase"):
 * the ask was to watch for false and missed wakes, keeping only times and scores.
 */
describe("the wake phrase's log", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "wake-log-"));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const path = () => join(dir, "wake-detections.log");
  const at = () => new Date("2027-01-01T06:17:36.123Z");

  it("writes a time, what happened and the score, one line each", async () => {
    const note = createWakeLog(path(), at);
    void note({ kind: "heard", score: 0.99512 });
    await note({ kind: "near", score: 0.43088 });
    expect(readFileSync(path(), "utf8")).toBe(
      "2027-01-01T06:17:36.123Z heard 0.995\n2027-01-01T06:17:36.123Z near 0.431\n",
    );
  });

  it("keeps one older file once the log is full, so it cannot grow without end", async () => {
    // A limit of one line's worth: the second write starts a new file.
    const note = createWakeLog(path(), at, 10);
    await note({ kind: "heard", score: 0.9 });
    await note({ kind: "near", score: 0.3 });
    await note({ kind: "near", score: 0.4 });
    expect(readFileSync(path(), "utf8")).toBe("2027-01-01T06:17:36.123Z near 0.400\n");
    expect(readFileSync(`${path()}.1`, "utf8")).toBe("2027-01-01T06:17:36.123Z near 0.300\n");
  });
});
