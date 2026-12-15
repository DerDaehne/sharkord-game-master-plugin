import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { roll } from "../dice/dice";
import { fakeContext } from "./fake-context";
import { HELP_LINES, registerHelp } from "./help";

const invoker: TInvokerContext = { userId: 4, source: "chat", locale: "en", channelId: 3 };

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

test("help-gamemaster answers any plugin user with the text and posts nothing", async () => {
  const { fake, run } = setup();

  const answer = await run();

  expect(answer).toBe(HELP_LINES.join("\n"));
  expect(fake.messages.size).toBe(0);
  expect(fake.pushes).toEqual([]);
  expect(fake.stored.size).toBe(0);
});

test("the help text names the page, roll, combat with its prerequisites, the game master role and notifications", async () => {
  const text = (await setup().run()) as string;

  expect(text).toMatch(/"Dragonbane"/);
  expect(text).toMatch(/\/roll d20/);
  expect(text).toMatch(/voice channel.*\/combat start/);
  expect(text).toMatch(/\/combat add Goblin_Chief adds an NPC after start/);
  expect(text).toMatch(/\/combat next.*\/combat swap.*\/combat end/);
  expect(text).toMatch(/"Game master role"/);
  expect(text).toMatch(/plugin notifications switched on/);
});

test("the roll examples in the help text are valid dice notation", () => {
  const examples = HELP_LINES.join("\n").match(/\/roll (\S+)/g)!.map((example) => example.slice(6).replace(/[,.]$/, ""));

  expect(examples).toEqual(["d20", "2d6+1", "3d6"]);
  for (const notation of examples) expect(() => roll(notation, () => 1)).not.toThrow();
});
