import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { home } from "../../tests/helpers/connectionHome";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { FirstMates } from "../core/devices/firstMates";
import { JoinedHome } from "../core/devices/joinedHome";
import { JOIN_WORDS, joinAsked, joinCommand, runJoinCommand } from "./joinCommand";

/**
 * The wall view's join command: a link read from standard input joins a
 * view that can take work off, and `--wall` turns the wall view on. The real
 * pairing behind it is tests/helpers/connectionHome.ts. `--size` is how a
 * small wall screen is set to Size 90 as it joins, with no file written by
 * hand.
 */

describe("the words join takes", () => {
  it("reads join and its one switch, and refuses anything else", () => {
    expect(joinCommand(["app", "join", "--wall"], false)).toEqual(["--wall"]);
    expect(joinCommand(["app", "link"], false)).toBeNull();
    expect(joinAsked([])).toEqual({ wall: false });
    expect(joinAsked(["--wall"])).toEqual({ wall: true });
    expect(joinAsked(["--wall", "--size=90"])).toEqual({ wall: true, size: 90 });
    expect(joinAsked(["--wall", "--wall"])).toBeNull();
    expect(joinAsked(["--wall", "--size=95"])).toBeNull();
    expect(joinAsked(["--wall", "--size=90", "--size=80"])).toBeNull();
    expect(joinAsked(["--size=90"])).toBeNull();
    expect(joinAsked(["--phone"])).toBeNull();
  });
});

const deps = (dataDir: string, text: string) => ({
  dataDir,
  link: async () => text,
  name: async () => "Kitchen wall",
  alive: () => false,
});

describe("joining from a link on standard input", () => {
  it("joins as a view that takes work off, turns the wall view on and never prints the link", async () => {
    const at = await home({ pairing: { joinsFromAnotherMac: true } });
    const { link } = at.pairing.invite({ kind: "mac", at: at.at });
    await at.connection.settled();
    const data = scratchDir("infinitary-join-command-");

    const result = await runJoinCommand(["--wall"], deps(data, `${link}\n`));

    expect(result).toEqual({ code: 0, out: `${JOIN_WORDS.joined.join("\n")}\n`, error: "" });
    expect(result.out + result.error).not.toContain(link);
    const joinedDir = join(data, "joined");
    expect(new JoinedHome(joinedDir).read()?.grant.kind).toBe("view");
    expect(new FirstMates(joinedDir).read()).toMatchObject({ own: false, shown: "home" });
    expect(new JoinedHome(joinedDir).look()?.appearance.wallView).toBe(true);
    expect(at.pairing.list().map((device) => device.name)).toContain("Kitchen wall");
  });

  it("sets the wall view's Size where the view reads it", async () => {
    const at = await home({ pairing: { joinsFromAnotherMac: true } });
    const { link } = at.pairing.invite({ kind: "mac", at: at.at });
    await at.connection.settled();
    const data = scratchDir("infinitary-join-command-");

    expect((await runJoinCommand(["--wall", "--size=90"], deps(data, link))).code).toBe(0);
    expect(new JoinedHome(join(data, "joined")).look()?.appearance).toMatchObject({
      wallView: true,
      size: 90,
    });
  });

  it("leaves the wall view off without --wall", async () => {
    const at = await home({ pairing: { joinsFromAnotherMac: true } });
    const { link } = at.pairing.invite({ kind: "mac", at: at.at });
    await at.connection.settled();
    const data = scratchDir("infinitary-join-command-");

    expect((await runJoinCommand([], deps(data, link))).code).toBe(0);
    expect(new JoinedHome(join(data, "joined")).look()).toBeNull();
  });

  it("says why it did not join and spends nothing", async () => {
    const at = await home({ pairing: { joinsFromAnotherMac: true } });
    const { link } = at.pairing.invite({ kind: "mac", at: at.at });
    await at.connection.settled();

    const empty = scratchDir("infinitary-join-command-");
    expect(await runJoinCommand([], deps(empty, " \n"))).toMatchObject({ code: 2 });
    expect(await runJoinCommand([], deps(empty, "not a link"))).toEqual({
      code: 1,
      out: "",
      error: `${JOIN_WORDS.notALink.join("\n")}\n`,
    });
    expect(await runJoinCommand(["--phone"], deps(empty, link))).toMatchObject({ code: 2 });

    // An app that holds the folder reads its first mates at its start.
    const held = scratchDir("infinitary-join-command-");
    mkdirSync(held, { recursive: true });
    writeFileSync(join(held, "SingletonLock"), "");
    const busy = await runJoinCommand([], { ...deps(held, link), alive: () => true });
    expect(busy.code).toBe(1);

    // A computer that already controls a first mate keeps it.
    const used = scratchDir("infinitary-join-command-");
    const first = await home({ pairing: { joinsFromAnotherMac: true } });
    const other = first.pairing.invite({ kind: "mac", at: first.at });
    await first.connection.settled();
    expect((await runJoinCommand([], deps(used, other.link))).code).toBe(0);
    const again = await runJoinCommand([], deps(used, link));
    expect(again).toEqual({ code: 1, out: "", error: `${JOIN_WORDS.has.join("\n")}\n` });
    // The refused link is still good for a computer that has none.
    expect(
      (await runJoinCommand([], deps(scratchDir("infinitary-join-command-"), link))).code,
    ).toBe(0);
  });
});
