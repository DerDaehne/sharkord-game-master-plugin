import { expect, test } from "bun:test";
import { registerCharacters } from "./characters";
import { fakeContext } from "./fake-context";
import { onLoad } from "./index";
import { createWriteQueue } from "./write-queue";

const CALLER = 7;

async function setup(serverLanguage: string) {
  const fake = fakeContext({ users: [{ id: CALLER, roleIds: [2] }], gmRole: 0, language: serverLanguage });
  const { languages } = await registerCharacters(fake.ctx, createWriteQueue());
  return { fake, languages };
}

test("the loaded plugin registers its settings in one call: the game master role, the language, English by default, and the voice channels with values, all by default", async () => {
  const fake = fakeContext({ users: [], gmRole: 0 });

  await onLoad(fake.ctx);

  expect(fake.settingRegistrations.length).toBe(1);
  const definitions = fake.settingRegistrations[0] as { key: string; type: string; defaultValue: unknown; options?: unknown; description?: string }[];
  expect(definitions.map(({ key }) => key)).toEqual(["gmRole", "language", "valueChannels"]);
  expect(definitions[2]).toMatchObject({ type: "channel", multiple: true, defaultValue: [], noneLabel: "All voice channels" });
  const language = definitions[1]!;
  expect([language.type, language.defaultValue, language.options]).toEqual([
    "enum",
    "en",
    [
      { value: "en", label: "English" },
      { value: "de", label: "Deutsch" },
    ],
  ]);
  expect(language.description).toContain("Command descriptions change after the plugin is switched off and on.");
});

test.each([
  ["de", "en", "de"],
  ["en", "de", "en"],
  ["de", "de", "de"],
  ["en", "en", "en"],
] as const)("a caller who chose %s on a server set to %s reads %s", async (chosen, serverLanguage, expected) => {
  const { fake, languages } = await setup(serverLanguage);
  fake.userData.set(CALLER, { language: chosen });

  expect(await languages.ofCaller(CALLER)).toBe(expected);
});

test.each(["en", "de"])("a caller without stored data reads the server's language %s", async (serverLanguage) => {
  const { languages } = await setup(serverLanguage);

  expect(await languages.ofCaller(CALLER)).toBe(serverLanguage);
});

test.each([["fr"], [5], ["__proto__"], ["toString"], ["constructor"], [["de"]], [null], ["DE"], [""]])(
  "a stored %p counts as no choice, so the caller reads the server's language",
  async (stored) => {
    const { fake, languages } = await setup("de");
    fake.userData.set(CALLER, { language: stored });

    expect(await languages.ofCaller(CALLER)).toBe("de");
  },
);

test("a change of the setting holds for the next text without a reload", async () => {
  const { fake, languages } = await setup("en");
  expect([languages.server(), await languages.ofCaller(CALLER)]).toEqual(["en", "en"]);

  fake.settings.language = "de";

  expect([languages.server(), await languages.ofCaller(CALLER)]).toEqual(["de", "de"]);
});

test.each([
  ["de", "en", "CHECK_BAD_VALUE: Der Wert muss eine ganze Zahl von 0 bis 20 sein. Fülle value aus, z. B. 12.", "Gewürfelt: 2d6 "],
  ["en", "de", "CHECK_BAD_VALUE: The value must be a whole number from 0 to 20. Fill in value, e.g. 12.", "Rolled 2d6 = "],
] as const)(
  "on a server set to %s, a caller who chose %s and whose choice cannot be read gets refusal and answer in the server's language",
  async (server, stored, refusal, answer) => {
    const fake = fakeContext({ users: [{ id: CALLER, roleIds: [2] }], gmRole: 0, language: server });
    await onLoad(fake.ctx);
    fake.userData.set(CALLER, { language: stored });
    fake.ctx.userData.get = async () => {
      throw new Error("The database is closed.");
    };
    const run = (name: string, args: object) =>
      fake.commands.get(name)!.executes({ userId: CALLER, source: "chat", locale: "en", channelId: 5 }, args).then(
        (text) => text,
        (error: Error) => error.message,
      );

    expect(await run("check", { value: "abc" })).toBe(refusal);
    expect([String(await run("roll", { term: "2d6" })).slice(0, answer.length), fake.messages.size]).toEqual([answer, 1]);
  },
);

async function adoptionSetup() {
  const fake = fakeContext({ users: [{ id: CALLER, roleIds: [2] }], gmRole: 0 });
  await onLoad(fake.ctx);
  const adopt = (payload: unknown) => fake.actions.get("language.adopt")!({ userId: CALLER, source: "api", locale: "en" }, payload);
  return { fake, adopt };
}

test("the first write stores the browser's language for a user without data", async () => {
  const { fake, adopt } = await adoptionSetup();

  await adopt({ language: "de" });

  expect(fake.userData.get(CALLER)).toEqual({ language: "de" });
});

test.each(["en", "de"])("the first write from a stale or failed-load copy keeps the stored choice %s and every other key", async (chosen) => {
  const { fake, adopt } = await adoptionSetup();
  fake.userData.set(CALLER, { language: chosen, other: 1 });

  await adopt({ language: chosen === "en" ? "de" : "en" });

  expect(fake.userData.get(CALLER)).toEqual({ language: chosen, other: 1 });
});

test("the first write keeps the user's other keys and replaces a stored value that is no language", async () => {
  const { fake, adopt } = await adoptionSetup();
  fake.userData.set(CALLER, { language: "fr", other: 1 });

  await adopt({ language: "de" });

  expect(fake.userData.get(CALLER)).toEqual({ language: "de", other: 1 });
});

test.each([[{ language: "fr" }], [{ language: "__proto__" }], [{}], [null], ["de"]])("a first write of %p is refused with the field and stores nothing", async (payload) => {
  const { fake, adopt } = await adoptionSetup();

  const refusal = await adopt(payload).then(
    () => "resolved",
    (error: Error) => error.message,
  );

  expect([refusal, fake.userData.has(CALLER)]).toEqual(["language: Must be one of en, de.", false]);
});

test("a setting that is no language counts as English", async () => {
  const { languages } = await setup("fr");

  expect(languages.server()).toBe("en");
});
