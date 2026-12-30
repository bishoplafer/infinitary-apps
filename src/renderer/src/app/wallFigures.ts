import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import {
  type QuotaProviderView,
  type QuotaSnapshotView,
  type QuotaWindowView,
  READING_STALE_AFTER_MS,
  servedProviderOf,
} from "@shared/quota";
import { type ComputerResourcesView, RESOURCE_MAX_AGE_MS } from "@shared/resources";

/** One bar of the wall view's readings. `percent` is what is left, absent when nothing read it. */
export type WallMeter = {
  id: string;
  label: string;
  percent?: number;
  pace?: QuotaWindowView["pace"];
  freeBytes?: number;
  resetsAtMs?: number;
};

type SampledReading = Extract<
  ComputerResourcesView["computers"][number]["reading"],
  { status: "fresh" }
>;

/** The last reading a window was given, dated by when its sample was taken. */
export type TakenReading = { reading: SampledReading; at: number };

/** The first mate's own computer in a resources read, which lists it under no computer id. */
export function homeComputer(view: ComputerResourcesView) {
  return view.computers.find((computer) => computer.computerId === null);
}

/**
 * The reading to keep after a read: a fresh one replaces it, and anything
 * else leaves the earlier one to be shown with its age.
 */
export function takenReading(
  held: TakenReading | undefined,
  view: ComputerResourcesView,
  receivedAt: number,
): TakenReading | undefined {
  const reading = homeComputer(view)?.reading;
  if (reading?.status !== "fresh") return held;
  return { reading, at: receivedAt - reading.ageMs };
}

export function readingIsOld(at: number, now: number, outOfReach: boolean): boolean {
  return outOfReach || now - at > RESOURCE_MAX_AGE_MS;
}

export function computerMeters(taken: TakenReading | undefined): WallMeter[] {
  const observation = taken?.reading.observation;
  const used = taken?.reading.memoryUsedBytes;
  const memory = observation?.memory;
  // The volume that holds the app's data, of however many the computer watches.
  const disk = observation?.disk?.volumes.find((volume) => volume.location?.kind === "app-data");
  const freeMemory = memory && used !== undefined ? memory.totalBytes - used : undefined;
  return [
    {
      id: "processor",
      label: m.viewWallProcessor(),
      ...(observation ? { percent: observation.cpu.idleFraction * 100 } : {}),
    },
    {
      id: "memory",
      label: m.viewWallMemory(),
      ...(memory && freeMemory !== undefined
        ? { percent: (freeMemory / memory.totalBytes) * 100, freeBytes: freeMemory }
        : {}),
    },
    {
      id: "disk",
      label: m.viewWallDisk(),
      ...(disk
        ? { percent: (disk.freeBytes / disk.totalBytes) * 100, freeBytes: disk.freeBytes }
        : {}),
    },
  ];
}

export type WallAccount = {
  key: string;
  title: string;
  /** When these figures were measured, given only when they are no longer current. */
  oldSince?: number;
  old: boolean;
  status: QuotaProviderView["status"];
  meters: WallMeter[];
};

/**
 * The session and weekly allowances, and a one-model weekly only when it
 * would stop that model before the all-models one does.
 */
function claudeMeters(windows: readonly QuotaWindowView[]): WallMeter[] {
  const weekly = windows.find((window) => window.id === "seven_day");
  const shown = windows.filter(
    (window) =>
      window.id === "five_hour" ||
      window.id === "seven_day" ||
      (window.id.startsWith("model:") &&
        window.percentRemaining !== undefined &&
        weekly?.percentRemaining !== undefined &&
        window.percentRemaining < weekly.percentRemaining),
  );
  return shown.map((window) => ({
    id: window.id,
    label:
      window.id === "five_hour"
        ? m.viewWallSession()
        : window.id === "seven_day"
          ? m.viewWallWeekly()
          : window.label,
    ...(window.percentRemaining === undefined ? {} : { percent: window.percentRemaining }),
    ...(window.pace === undefined ? {} : { pace: window.pace }),
    ...(window.resetsAtMs === undefined ? {} : { resetsAtMs: window.resetsAtMs }),
  }));
}

export function claudeAccounts(
  snapshot: QuotaSnapshotView,
  now: number,
  outOfReach: boolean,
): WallAccount[] {
  return snapshot.providers
    .filter(
      (row) => servedProviderOf(row.provider) === CLAUDE_PROVIDER_ID && row.status !== "skipped",
    )
    .map((row, index) => {
      // A row the sensor read this time carries no date of its own.
      const measuredAt = row.measuredAt ?? (row.status === "ok" ? snapshot.fetchedAt : undefined);
      const old =
        outOfReach ||
        row.stale ||
        row.status !== "ok" ||
        measuredAt === undefined ||
        now - measuredAt > READING_STALE_AFTER_MS;
      return {
        key: row.accountId ?? String(index),
        // `accountLabel` is a Claude account's sign-in email, never shown here.
        title: [row.label, row.panelAccountLabel].filter(Boolean).join(" · "),
        old,
        ...(old && measuredAt !== undefined ? { oldSince: measuredAt } : {}),
        status: row.status,
        meters: claudeMeters(row.windows),
      };
    });
}
