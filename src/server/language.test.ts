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

test("the loaded plugin registers its settings in one call: the game master role and the language, English by default", async () => {
  const fake = fakeContext({ users: [], gmRole: 0 });

  await onLoad(fake.ctx);

  expect(fake.settingRegistrations.length).toBe(1);
  const definitions = fake.settingRegistrations[0] as { key: string; type: string; defaultValue: unknown; options?: unknown; description?: string }[];
  expect(definitions.map(({ key }) => key)).toEqual(["gmRole", "language"]);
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

test("a setting that is no language counts as English", async () => {
  const { languages } = await setup("fr");

  expect(languages.server()).toBe("en");
});
