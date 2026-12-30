import type { QuotaProviderView, QuotaSnapshotView } from "@shared/quota";
import type { ComputerResourcesView } from "@shared/resources";
import { describe, expect, it } from "vitest";
import { claudeAccounts, computerMeters, readingIsOld, takenReading } from "./wallFigures";

// Intent: docs/view.md, "The wall view": the readings say what is left of the
// first mate's computer and of each Claude account, and a figure nothing read,
// or one no longer current, is never shown as 0 or as current.

const GB = 1024 ** 3;
const NOW = Date.UTC(2026, 11, 30, 5, 0, 0);

function volume(id: number, kind: "app-data" | "work-area", freeGb: number, totalGb: number) {
  return {
    id,
    location: { kind },
    freeBytes: freeGb * GB,
    totalBytes: totalGb * GB,
    state: "normal" as const,
    diagnosing: false,
    growth: [],
  };
}

function resources(ageMs: number): ComputerResourcesView {
  return {
    computers: [
      {
        computerId: null,
        label: "Studio Mac",
        reading: {
          status: "fresh",
          ageMs,
          memoryUsedBytes: 48 * GB,
          observation: {
            status: "sampled",
            epoch: "8f14e45f-ceea-4c6a-9b1e-2f0d7a4c1b2a",
            sequence: 12,
            sampleMs: 2000,
            cpu: { logicalCpus: 18, idleFraction: 0.75 },
            memory: { totalBytes: 64 * GB, freeBytes: GB },
            disk: {
              incomplete: false,
              volumes: [volume(1, "work-area", 10, 100), volume(2, "app-data", 500, 2000)],
            },
          },
        },
      },
    ],
  };
}

const outOfReach: ComputerResourcesView = {
  computers: [
    {
      computerId: null,
      label: "Studio Mac",
      reading: { status: "unknown", reason: "out-of-reach" },
    },
  ],
};

describe("the wall view's computer readings", () => {
  it("fills each bar with what is left, the disk being the volume that holds the app's data", () => {
    expect(computerMeters(takenReading(undefined, resources(0), NOW))).toMatchObject([
      { id: "processor", percent: 75 },
      { id: "memory", percent: 25, freeBytes: 16 * GB },
      { id: "disk", percent: 25, freeBytes: 500 * GB },
    ]);
  });

  it("gives no figure, rather than 0, before anything was read", () => {
    expect(computerMeters(undefined).map((meter) => meter.percent)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("keeps the last reading, dated by its sample, when the next one is missing", () => {
    const held = takenReading(undefined, resources(4_000), NOW);
    const after = takenReading(held, outOfReach, NOW + 60_000);
    expect(after?.at).toBe(NOW - 4_000);
    expect(computerMeters(after)[0]?.percent).toBe(75);
    expect(readingIsOld(NOW - 4_000, NOW + 60_000, false)).toBe(true);
    expect(readingIsOld(NOW, NOW + 2_000, false)).toBe(false);
    expect(readingIsOld(NOW, NOW + 2_000, true)).toBe(true);
  });
});

function claude(account: number, rest: Partial<QuotaProviderView> = {}): QuotaProviderView {
  return {
    provider: "claude",
    label: "Claude",
    accountId: `acct_${account}`,
    accountLabel: `person${account}@example.com`,
    panelAccountLabel: `Account ${account}`,
    account: `person${account}@example.com`,
    status: "ok",
    stale: false,
    windows: [
      { id: "five_hour", label: "Session", percentRemaining: 68 },
      { id: "seven_day", label: "Weekly", percentRemaining: 31 },
      { id: "model:opus", label: "Opus weekly", percentRemaining: 12 },
      { id: "model:sonnet", label: "Sonnet weekly", percentRemaining: 90 },
    ],
    ...rest,
  };
}

function snapshot(providers: QuotaProviderView[]): QuotaSnapshotView {
  return { generatedAt: new Date(NOW).toISOString(), fetchedAt: NOW, providers };
}

describe("the wall view's Claude readings", () => {
  it("shows session and weekly, and a one-model limit only when less of it is left", () => {
    const [account] = claudeAccounts(snapshot([claude(1)]), NOW, false);
    expect(account?.meters.map((meter) => [meter.id, meter.percent])).toEqual([
      ["five_hour", 68],
      ["seven_day", 31],
      ["model:opus", 12],
    ]);
  });

  // Intent: a person asked for the wall view to name them as their own computer does.
  it("names each Claude account as Settings does, by its sign-in email, and leaves other providers out", () => {
    const accounts = claudeAccounts(
      snapshot([claude(1), claude(2), claude(3, { provider: "codex", label: "ChatGPT" })]),
      NOW,
      false,
    );
    expect(accounts.map((account) => account.title)).toEqual([
      "person1@example.com",
      "person2@example.com",
    ]);
  });

  it("dates a figure that is no longer current", () => {
    const hourAgo = NOW - 60 * 60_000;
    const [current, carried, away] = [
      claudeAccounts(snapshot([claude(1)]), NOW, false),
      claudeAccounts(snapshot([claude(1, { stale: true, measuredAt: hourAgo })]), NOW, false),
      claudeAccounts(snapshot([claude(1)]), NOW, true),
    ].map(([account]) => account);
    expect([current?.old, current?.oldSince]).toEqual([false, undefined]);
    expect([carried?.old, carried?.oldSince]).toEqual([true, hourAgo]);
    expect([away?.old, away?.oldSince]).toEqual([true, NOW]);
  });
});
