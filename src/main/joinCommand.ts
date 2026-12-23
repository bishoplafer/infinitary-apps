import { join } from "node:path";
import { thisDeviceUser } from "@core/devices/deviceUser";
import { claimLink, type DialOptions, PairRefusedError } from "@core/devices/dial";
import { FirstMates } from "@core/devices/firstMates";
import { JoinedHome } from "@core/devices/joinedHome";
import { hostPlatform } from "@core/platform";
import { COMPUTER } from "@shared/deviceNames";
import { parsePairingLink } from "@shared/devices";
import * as m from "@shared/i18n/messages.generated";
import { DEFAULT_APPEARANCE, DEFAULT_LAYOUT, UI_SIZES, type UiSize } from "@shared/preferences";
import { lockHolder, processAlive } from "./runCommand";
import { commandWords } from "./workCommand";

/**
 * `infinitary join [--wall [--size=N]]` (docs/view.md, "The wall view"): joins this
 * computer to another's first mate as a view that only controls, with the
 * link read from standard input so it never stands in a command line, a file
 * or this command's output. The link is the one the other computer's
 * `infinitary link` prints. It starts nothing and opens no window; the app
 * opened afterwards shows that first mate. `--wall` also turns the wall view
 * on in this computer's own look, and `--size` sets that look's Size.
 */

export const JOIN_WORDS = {
  get usage() {
    return [
      "Usage: infinitary join [--wall [--size=N]] < link",
      `Reads one link from standard input, made by infinitary link on another ${COMPUTER.one}, and joins that first mate as a view that can take work off.`,
      "With --wall, it also turns on the wall view: the full screen, larger controls and the display kept awake.",
      m.devicesJoinSizeUsage({ sizes: UI_SIZES.join(", ") }),
    ];
  },
  noLink: [
    "No link came on standard input.",
    "Pipe the link in, as in: infinitary join --wall < link",
  ],
  notALink: ["That is not a link from infinitary link."],
  running: [
    "Infinitary is open here, so this cannot change what it controls.",
    "Quit it, then run this again.",
  ],
  joined: ["Joined.", "Open Infinitary here to see it."],
  has: [
    `This ${COMPUTER.one} already controls a first mate, or keeps its own.`,
    "Leave it from Infinitary's settings first, or join from a fresh data folder.",
  ],
  refused: (reason: string) => [`That first mate did not take the link: ${reason}`],
  unreachable: [
    "That first mate did not answer. Check the link is current and the computer is on.",
  ],
} as const;

export function joinCommand(argv: readonly string[], defaultApp: boolean): string[] | null {
  const words = commandWords(argv, defaultApp);
  return words?.[0] === "join" ? words.slice(1) : null;
}

export type JoinAsked = { wall: boolean; size?: UiSize };

/** What the words ask, or null when one is unknown or said twice. */
export function joinAsked(words: readonly string[]): JoinAsked | null {
  const asked: JoinAsked = { wall: false };
  for (const word of words) {
    // One word, `--size=90`: Chromium reads a value apart from its switch as a file.
    const size = UI_SIZES.find((value) => word === `--size=${value}`);
    if (word === "--wall" && !asked.wall) asked.wall = true;
    else if (size !== undefined && asked.size === undefined) asked.size = size;
    else return null;
  }
  return asked.size !== undefined && !asked.wall ? null : asked;
}

export type JoinOutput = { code: number; out: string; error: string };

export type JoinDeps = {
  dataDir: string;
  /** The text on standard input. */
  link: () => Promise<string>;
  name: () => Promise<string>;
  now?: () => number;
  dial?: DialOptions;
  alive?: (pid: number) => boolean;
  platform?: NodeJS.Platform;
};

const lines = (text: readonly string[]) => `${text.join("\n")}\n`;

/**
 * Joins, or says why not. Refused without spending the link when the app
 * holds the folder, since a running app reads the first mates it kept at its
 * start, and when this computer already has a first mate of its own or one
 * it controls, which a join would replace.
 */
export async function runJoinCommand(
  words: readonly string[],
  deps: JoinDeps,
): Promise<JoinOutput> {
  const asked = joinAsked(words);
  if (!asked) return { code: 2, out: "", error: lines(JOIN_WORDS.usage) };
  const platform = deps.platform ?? hostPlatform();
  const holder = lockHolder(deps.dataDir, platform);
  if (holder === undefined || (holder !== null && (deps.alive ?? processAlive)(holder)))
    return { code: 1, out: "", error: lines(JOIN_WORDS.running) };
  const joinedDir = join(deps.dataDir, "joined");
  const firstMates = new FirstMates(joinedDir, () => {});
  if (new JoinedHome(joinedDir, () => {}).read() || firstMates.read().entries.length > 0)
    return { code: 1, out: "", error: lines(JOIN_WORDS.has) };
  const text = (await deps.link()).trim();
  if (!text) return { code: 2, out: "", error: lines(JOIN_WORDS.noLink) };
  try {
    parsePairingLink(text);
  } catch {
    return { code: 1, out: "", error: lines(JOIN_WORDS.notALink) };
  }
  const user = await thisDeviceUser({ platform, getuid: process.getuid });
  if (!user) return { code: 1, out: "", error: lines(JOIN_WORDS.refused("no user here")) };
  try {
    const grant = await claimLink(
      text,
      {
        kind: "mac",
        name: await deps.name(),
        window: true,
        user,
        controls: true,
      },
      deps.dial,
    );
    firstMates.joinAsTop(grant, (deps.now ?? Date.now)());
  } catch (error) {
    return {
      code: 1,
      out: "",
      error: lines(
        error instanceof PairRefusedError
          ? JOIN_WORDS.refused(error.message)
          : JOIN_WORDS.unreachable,
      ),
    };
  }
  if (asked.wall)
    new JoinedHome(joinedDir, () => {}).setLook({
      appearance: {
        ...DEFAULT_APPEARANCE,
        wallView: true,
        ...(asked.size === undefined ? {} : { size: asked.size }),
      },
      layout: DEFAULT_LAYOUT,
    });
  return { code: 0, out: lines(JOIN_WORDS.joined), error: "" };
}
