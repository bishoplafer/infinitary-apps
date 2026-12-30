export interface QuotaMeterProps {
  /** Window label, e.g. "session", "weekly", "opus weekly". */
  label?: string;
  /** 0–100. Omit for "no data". */
  percentRemaining?: number;
  /** Pace: ahead (green) / on_pace (accent) / behind (amber) / unknown. ≤10% remaining always shows danger. */
  pace?: "ahead" | "on_pace" | "behind" | "unknown";
  /** e.g. "resets Fri 9am". */
  resetText?: string;
  style?: React.CSSProperties;
  /** Leave the pace word off; the bar keeps its color and "low" stays. */
  hidePace?: boolean;
  /** Let the value drop under the label in a narrow column. */
  wrapValue?: boolean;
}
