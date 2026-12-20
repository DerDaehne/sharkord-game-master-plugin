import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { ROLL_HELP, type RollDie } from "../dice/dice";
import { fakeContext } from "./fake-context";
import { languagesOf } from "./language";
import { PLUGIN_PERMISSIONS } from "./rights";
import { registerRoll } from "./roll";

const OWNER = 1;
const GM = 2;
const PLAYER = 7;
const GM_ROLE = 5;
// No user of the host has this id.
const UNKNOWN = 42;
const HINT = "Only you and the game master see it; a game master who is offline does not get it.";

/** Faces in the given order, then 3 for ever. */
const facesDie =
  (...faces: number[]): RollDie =>
  () =>
    faces.shift() ?? 3;

function setup(faces: number[] = []) {
  // The owner also holds the game master role, so a list with doubles would show.
  const users = [
    { id: OWNER, roleIds: [1, GM_ROLE], name: "Owner" },
    { id: GM, roleIds: [GM_ROLE], name: "Gwen" },
    { id: PLAYER, roleIds: [2], name: "Alice" },
    { id: 8, roleIds: [2], name: "Bob" },
  ];
  const fake = fakeContext({ users, gmRole: GM_ROLE });
  const gmRole = { id: GM_ROLE };
  // The commands never change a character; roll.test.ts wires the real write path.
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  const languages = languagesOf(fake.ctx, () => fake.settings.language);
  registerRoll(fake.ctx, { gmRoleId: () => gmRole.id, changeCharacter: async () => undefined, languages }, facesDie(...faces));
  const run = (command: "db-roll" | "db-check", args: object, userId = PLAYER) =>
    fake.commands.get(command)!.executes({ userId, source: "chat", locale: "en", channelId: 5 } satisfies TInvokerContext, args);
  return { ...fake, gmRole, run };
}

test("/db-roll and /db-check take secret last, as an optional yes or no whose description starts with Optional", () => {
  const { commands } = setup();

  for (const name of ["db-roll", "db-check"]) {
    const last = commands.get(name)!.args!.at(-1) as { name: string; type: string; required?: boolean; description: string };
    expect({ name, arg: last.name, type: last.type, required: last.required === true, optional: last.description.startsWith("Optional") }).toEqual({
      name,
      arg: "secret",
      type: "boolean",
      required: false,
      optional: true,
    });
  }
});

test("secret left empty or set to No rolls into the channel as before and pushes nothing", async () => {
  const runs = [
    ["db-roll", { term: "2d6+1" }, [3, 4]],
    ["db-check", { value: "12", mode: "boon" }, [15, 1]],
  ] as const;

  for (const [command, args, faces] of runs) {
    const empty = setup([...faces]);
    const no = setup([...faces]);

    const answers = [await empty.run(command, args), await no.run(command, { ...args, secret: false })];

    expect(answers[1]).toBe(answers[0]);
    expect(answers[0]).not.toContain(HINT);
    expect([...no.messages.values()]).toEqual([...empty.messages.values()]);
    expect(no.messages.size).toBe(1);
    expect([...empty.pushes, ...no.pushes]).toEqual([]);
  }
});

test("/db-roll with secret sends no message, answers the result with the hint and pushes the same text once to the game masters", async () => {
  const { run, messages, pushes } = setup([3, 4]);

  const answer = await run("db-roll", { term: "2d6", part2: "+1", secret: true });

  expect(messages.size).toBe(0);
  expect(answer).toBe(`Rolled 2d6+1 = 8. ${HINT}`);
  expect(pushes).toEqual([{ to: "users", userIds: [OWNER, GM], data: { type: "secretRoll", userId: PLAYER, name: "Alice", text: "2d6+1 = 8", lang: "en" } }]);
  expect(answer).toContain((pushes[0]!.data as { text: string }).text);
});

test("/db-check with secret sends no message, answers the check with the hint and pushes the same text once to the game masters", async () => {
  const { run, messages, pushes } = setup([15, 1]);

  const answer = await run("db-check", { value: "12", mode: "boon", secret: true });

  const text = "Check against 12 with a boon: 15 and 1, kept 1. Dragon, a success.";
  expect(messages.size).toBe(0);
  expect(answer).toBe(`${text} ${HINT}`);
  expect(pushes).toEqual([{ to: "users", userIds: [OWNER, GM], data: { type: "secretRoll", userId: PLAYER, name: "Alice", text, lang: "en" } }]);
});

test("a secret roll goes to the owner alone without a game master role, else to the owner and each role holder once, a rolling game master included", async () => {
  const { run, pushes, gmRole } = setup();
  const recipients = async (userId: number) => {
    await run("db-roll", { term: "d20", secret: true }, userId);
    const last = pushes.at(-1)!;
    return last.to === "users" ? last.userIds : `to voice channel ${last.channelId}`;
  };

  expect(await recipients(PLAYER)).toEqual([OWNER, GM]);
  expect(await recipients(GM)).toEqual([OWNER, GM]);
  expect(await recipients(OWNER)).toEqual([OWNER, GM]);
  gmRole.id = 0;
  expect(await recipients(PLAYER)).toEqual([OWNER]);
  expect(await recipients(GM)).toEqual([OWNER]);
  expect(pushes.length).toBe(5);
});

test("a secret roll with bad notation or a bad check answers only the caller and pushes nothing", async () => {
  const { run, messages, pushes } = setup();
  const failures = [
    ["db-roll", { term: "0d6" }, `Cannot roll 0d6: a term needs at least 1 die. ${ROLL_HELP}`],
    ["db-roll", { term: "1", part2: "+", part3: "1", part4: "+", extra: "1" }, `Cannot roll: a roll has at most four parts. ${ROLL_HELP}`],
    ["db-check", { value: "21" }, "CHECK_BAD_VALUE: The value must be a whole number from 0 to 20. Fill in value, e.g. 12."],
    ["db-check", { value: "12", mode: "boonx" }, "CHECK_BAD_MODE: Leave the field mode empty, or fill it with boon or bane."],
  ] as const;

  for (const [command, args, message] of failures) await expect(run(command, { ...args, secret: true })).rejects.toThrow(message);
  expect(messages.size).toBe(0);
  expect(pushes).toEqual([]);
});

test("a caller who chose German gets the answers of /db-roll and /db-check in German, a secret one with the German hint", async () => {
  const { run, userData } = setup([3, 4, 15, 1, 5, 15, 1, 3, 4, 15, 1]);
  userData.set(PLAYER, { language: "de" });
  const hint = "Nur du und die Spielleitung sehen das Ergebnis; eine Spielleitung, die offline ist, bekommt es nicht.";

  const answers = [
    await run("db-roll", { term: "2d6", part2: "+1" }),
    await run("db-check", { value: "12", mode: "boon" }),
    await run("db-check", { value: "12" }),
    await run("db-check", { value: "12", mode: "bane" }),
    await run("db-roll", { term: "2d6+1", secret: true }),
    await run("db-check", { value: "12", mode: "boon", secret: true }),
  ];

  expect(answers).toEqual([
    "Gewürfelt: 2d6+1 = 8",
    "Probe gegen 12 mit Vorteil: 15 und 1, behalten 1. Drache, ein Erfolg.",
    "Probe gegen 12: 5. Erfolg.",
    "Probe gegen 12 mit Nachteil: 15 und 1, behalten 15. Fehlschlag.",
    `Gewürfelt: 2d6+1 = 8. ${hint}`,
    `Probe gegen 12 mit Vorteil: 15 und 1, behalten 1. Drache, ein Erfolg. ${hint}`,
  ]);
});

test("on a server set to German a secret check goes to the game masters in German, named so, and the English roller reads English", async () => {
  const { run, pushes, settings, userData } = setup([15, 1]);
  settings.language = "de";
  userData.set(PLAYER, { language: "en" });

  const answer = await run("db-check", { value: "12", mode: "boon", secret: true });

  expect(answer).toBe(`Check against 12 with a boon: 15 and 1, kept 1. Dragon, a success. ${HINT}`);
  expect(pushes.map(({ data }) => data)).toEqual([
    { type: "secretRoll", userId: PLAYER, name: "Alice", text: "Probe gegen 12 mit Vorteil: 15 und 1, behalten 1. Drache, ein Erfolg.", lang: "de" },
  ]);
});

test("on a server set to English a German roller's secret roll goes to the game masters in English", async () => {
  const { run, pushes, userData } = setup([15, 1]);
  userData.set(PLAYER, { language: "de" });

  await run("db-check", { value: "12", secret: true });

  expect(pushes.map(({ data }) => data)).toEqual([{ type: "secretRoll", userId: PLAYER, name: "Alice", text: "Check against 12: 15. Failure.", lang: "en" }]);
});

test("a roller the host does not know is named by id in the server's language, in the channel and in a secret roll", async () => {
  const { run, pushes, messages, settings } = setup([3, 4]);
  settings.language = "de";

  await run("db-roll", { term: "d6" }, UNKNOWN);
  await run("db-roll", { term: "d6", secret: true }, UNKNOWN);

  expect([...messages.values()].map(({ content }) => content)).toEqual(["<p><strong>Nutzer 42</strong> würfelt d6 = <strong>3</strong></p>"]);
  expect(pushes.map(({ data }) => (data as { name: string }).name)).toEqual(["Nutzer 42"]);
});

test("a caller who chose English on a German server gets the answers in English", async () => {
  const { run, userData, settings } = setup([3, 4]);
  settings.language = "de";
  userData.set(PLAYER, { language: "en" });

  expect(await run("db-roll", { term: "2d6+1", secret: true })).toBe(`Rolled 2d6+1 = 8. ${HINT}`);
});
