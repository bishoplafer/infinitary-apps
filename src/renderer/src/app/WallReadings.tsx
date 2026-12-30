import { fileSizeWords } from "@shared/attachments";
import { HERE } from "@shared/deviceNames";
import * as m from "@shared/i18n/messages.generated";
import { resetWhen } from "@shared/modelWhy";
import type { QuotaSnapshotView } from "@shared/quota";
import { type ComputerResourcesView, RESOURCE_DEMAND_RENEW_MS } from "@shared/resources";
import { type ReactNode, useEffect, useState } from "react";
import { QuotaMeter } from "../design/quota/QuotaMeter";
import { useHereAs } from "../devices/useFirstMatePlace";
import { resourcePushes } from "../plugins/reads/appExecutor";
import { emptyQuotaText, measuredAgeText } from "../settings/accountRows";
import { useShellStore } from "./store";
import {
  claudeAccounts,
  computerMeters,
  homeComputer,
  readingIsOld,
  type TakenReading,
  takenReading,
  type WallMeter,
} from "./wallFigures";

/**
 * The wall view's left column (docs/view.md, "The wall view"): what the first
 * mate's computer and its Claude accounts have left.
 */
export function WallReadings({ away }: { away: boolean }) {
  const outOfReach = useShellStore(
    (s) => s.thisMac?.role === "view" && s.thisMac.contact !== "in-reach",
  );
  const here = useHereAs();
  const [computer, setComputer] = useState<{ label?: string; taken?: TakenReading }>({});
  const [quota, setQuota] = useState<QuotaSnapshotView | null>(null);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let live = true;
    const show = (view: ComputerResourcesView) => {
      if (!live) return;
      const receivedAt = Date.now();
      setComputer((held) => ({
        label: homeComputer(view)?.label ?? held.label,
        taken: takenReading(held.taken, view, receivedAt),
      }));
      setNow(receivedAt);
    };
    const stop = resourcePushes(show);
    // Asking is also what keeps the computer sampling.
    const read = () => {
      setNow(Date.now());
      void window.infinitary.plugins
        .read("computers.resources", {})
        .then(show)
        // A read that fails leaves the last reading, which ages on screen.
        .catch(() => {});
    };
    read();
    const timer = window.setInterval(read, RESOURCE_DEMAND_RENEW_MS);
    return () => {
      live = false;
      stop();
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (outOfReach) return;
    let live = true;
    const stop = window.infinitary.quota.onSnapshot((snapshot) => {
      if (live) setQuota(snapshot);
    });
    void window.infinitary.quota
      .snapshot()
      .then((snapshot) => {
        if (live && snapshot) setQuota(snapshot);
      })
      .catch(() => {});
    return () => {
      live = false;
      stop();
    };
  }, [outOfReach]);

  const { taken } = computer;
  const accounts = quota ? claudeAccounts(quota, now, outOfReach) : [];
  return (
    <section data-rail="left" data-wall-readings="" aria-label={m.viewWallReadings()} inert={away}>
      <Group
        title={computer.label ?? here(HERE.this)}
        age={
          taken && readingIsOld(taken.at, now, outOfReach)
            ? measuredAgeText(taken.at, now)
            : undefined
        }
      >
        {computerMeters(taken).map((meter) => (
          <Meter
            key={meter.id}
            meter={meter}
            old={!taken || readingIsOld(taken.at, now, outOfReach)}
          />
        ))}
      </Group>
      {accounts.length === 0 && (
        <Group title={m.viewWallClaude()}>
          <Words>{m.uiQuotaNoData()}</Words>
        </Group>
      )}
      {accounts.map((account) => (
        <Group
          key={account.key}
          title={account.title}
          age={account.oldSince === undefined ? undefined : measuredAgeText(account.oldSince, now)}
        >
          {account.meters.length === 0 ? (
            <Words>{emptyQuotaText(account.status)}</Words>
          ) : (
            account.meters.map((meter) => <Meter key={meter.id} meter={meter} old={account.old} />)
          )}
        </Group>
      ))}
    </section>
  );
}

function Group({ title, age, children }: { title: string; age?: string; children: ReactNode }) {
  return (
    <div
      data-wall-reading=""
      style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)" }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          columnGap: "var(--space-3)",
        }}
      >
        <h2
          style={{
            margin: 0,
            fontSize: "var(--text-md)",
            fontWeight: 500,
            color: "var(--fg-1)",
            overflowWrap: "anywhere",
          }}
        >
          {title}
        </h2>
        {age && (
          <span
            data-wall-reading-age=""
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "var(--text-sm)",
              color: "var(--warn)",
            }}
          >
            {age}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

function Words({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: "var(--text-sm)", color: "var(--fg-3)" }}>{children}</div>;
}

function Meter({ meter, old }: { meter: WallMeter; old: boolean }) {
  const resetText =
    meter.freeBytes !== undefined
      ? m.viewWallFree({ size: fileSizeWords(meter.freeBytes) })
      : meter.resetsAtMs !== undefined
        ? m.uiTaskFactsResets({ when: resetWhen(meter.resetsAtMs) })
        : undefined;
  return (
    <QuotaMeter
      label={meter.label}
      percentRemaining={meter.percent}
      // An old figure keeps its length and gives up its color.
      pace={old ? "unknown" : (meter.pace ?? "on_pace")}
      resetText={resetText}
      hidePace
      wrapValue
    />
  );
}
