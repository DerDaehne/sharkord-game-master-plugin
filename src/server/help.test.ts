import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { roll } from "../dice/dice";
import { fakeContext } from "./fake-context";
import { HELP_LINES, HELP_SHORT, registerHelp, ROLL_EXAMPLES } from "./help";

const invoker: TInvokerContext = { userId: 4, source: "chat", locale: "en", channelId: 3 };
const SHORT_LIMIT = 160;

function setup() {
  const fake = fakeContext({ users: [{ id: 4, roleIds: [2] }], gmRole: 5 });
  registerHelp(fake.ctx);
  const help = fake.commands.get("help-gamemaster")!;
  return { fake, help, run: () => help.executes(invoker, undefined) };
}

test("help-gamemaster is ephemeral and takes no arguments", () => {
  const { help } = setup();

  expect(help.ephemeral).toBe(true);
  expect((help as { args?: unknown }).args).toBeUndefined();
});

test("help-gamemaster describes itself so the composer shows what it does", () => {
  const { help } = setup();

  expect((help as { description?: string }).description).toMatch(/plugin/);
});

test("help-gamemaster answers any plugin user with the short text and posts nothing", async () => {
  const { fake, run } = setup();

  const answer = await run();

  expect(answer).toBe(HELP_SHORT);
  expect(fake.messages.size).toBe(0);
  expect(fake.pushes).toEqual([]);
  expect(fake.stored.size).toBe(0);
});

test("the short answer fits the host's four-second toast and names the page, roll and combat start", () => {
  expect(HELP_SHORT.length).toBeLessThanOrEqual(SHORT_LIMIT);
  expect(HELP_SHORT).toMatch(/"Dragonbane" page/);
  expect(HELP_SHORT).toMatch(/\/roll 2d6\+1/);
  expect(HELP_SHORT).toMatch(/voice.*\/combat start/);
});

test("the full text names the page, roll, combat with its prerequisites, the game master role and notifications", () => {
  const text = HELP_LINES.join("\n");

  expect(text).toMatch(/"Dragonbane"/);
  expect(text).toMatch(/\/roll d20/);
  expect(text).toMatch(/voice channel.*\/combat start/);
  expect(text).toMatch(/\/combat add Goblin_Chief adds an NPC after start/);
  expect(text).toMatch(/\/combat next.*\/combat swap.*\/combat end/);
  expect(text).toMatch(/"Game master role"/);
  expect(text).toMatch(/plugin notifications switched on/);
});

test("every roll example is in the full text and rolls once typed as the roll command takes it", () => {
  const text = HELP_LINES.join("\n");

  expect(ROLL_EXAMPLES).toContain("3d6 + 2");
  for (const example of ROLL_EXAMPLES) {
    expect(text).toContain(`/roll ${example}`);
    expect(() => roll(example.split(" ").join(""), () => 1)).not.toThrow();
  }
});

test("the server's help lines are the shared module's, which imports nothing", async () => {
  const shared = await import("../help-text");

  expect(HELP_LINES === shared.HELP_LINES && ROLL_EXAMPLES === shared.ROLL_EXAMPLES).toBe(true);
  expect(await Bun.file(new URL("../help-text.ts", import.meta.url)).text()).not.toMatch(/^\s*(import|export .* from)\b/m);
});

test("the short answer points to the Help area of the page", () => {
  expect(HELP_SHORT).toMatch(/help.*"Dragonbane" page/);
});

test("the short roll example is valid dice notation", () => {
  expect(() => roll(HELP_SHORT.match(/\/roll (\S+?)\./)![1]!, () => 1)).not.toThrow();
});
