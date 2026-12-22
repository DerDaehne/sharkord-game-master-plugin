import { expect, test } from "bun:test";
import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { Character, CharacterView, GameMasterContract } from "../contract";
import type { CheckOutcome, CheckResult } from "../dice/check";
import { fakeContext } from "./fake-context";
import { onLoad, onUnload } from "./index";

type ActionHandler = (invoker: TInvokerContext, payload: unknown) => Promise<unknown>;

function fakeLoadContext() {
  const actions = new Map<string, ActionHandler>();
  const ui = { enabled: false };
  const ctx = {
    actions: {
      register: (action: { name: string; executes: ActionHandler }) => actions.set(action.name, action.executes),
    },
    commands: { register: () => {} },
    permissions: { register: () => {} },
    settings: { register: async () => ({ get: () => 0 }) },
    events: { on: () => () => {} },
    ui: {
      enable: () => {
        ui.enabled = true;
      },
      disable: () => {
        ui.enabled = false;
      },
    },
  } as unknown as PluginContext<GameMasterContract>;
  return { ctx, actions, ui };
}

const invoker: TInvokerContext = { userId: 7, source: "api", locale: "en" };

test("ping action answers pong", async () => {
  const { ctx, actions } = fakeLoadContext();
  expect(actions.has("ping")).toBe(false);

  await onLoad(ctx);

  const ping = actions.get("ping");
  expect(ping).toBeDefined();
  expect(await ping!(invoker, undefined)).toBe("pong");
});

test("onLoad enables the plugin UI so its pages render", async () => {
  const { ctx, ui } = fakeLoadContext();
  expect(ui.enabled).toBe(false);

  await onLoad(ctx);

  expect(ui.enabled).toBe(true);
});

test("onLoad registers the help-gamemaster command", async () => {
  const fake = fakeContext({ users: [], gmRole: 0 });

  await onLoad(fake.ctx);

  expect(fake.commands.has("help-gamemaster")).toBe(true);
});

test("onLoad declares the permissions roll and combat for everyone, once and before any command or action", async () => {
  const fake = fakeContext({ users: [], gmRole: 0 });

  await onLoad(fake.ctx);

  const declared = [...fake.permissions.values()].map(({ key, name, defaultAccess }) => ({ key, name, defaultAccess }));
  expect(declared).toEqual([
    { key: "roll", name: "Roll dice", defaultAccess: "everyone" },
    { key: "combat", name: "Run combat", defaultAccess: "everyone" },
  ]);
  expect([...fake.permissions.values()].map(({ description }) => (description ?? "").length > 0)).toEqual([true, true]);
  expect([fake.registrations.indexOf("permissions"), fake.registrations.lastIndexOf("permissions")]).toEqual([0, 0]);
});

test("rolling asks for the permission roll, the combat command for combat, and nothing else for any permission", async () => {
  const fake = fakeContext({ users: [], gmRole: 0 });

  await onLoad(fake.ctx);

  const asked = [...fake.policies].map(([name, policy]) => [name, policy.requiresPermission ?? null, policy.requiresNativePermission ?? null]);
  expect(asked).toEqual([
    ["action:ping", null, null],
    ["action:char.create", null, null],
    ["action:char.get", null, null],
    ["action:char.listMine", null, null],
    ["action:char.listParty", null, null],
    ["action:char.update", null, null],
    ["action:char.delete", null, null],
    ["action:char.setActive", null, null],
    ["action:char.voiceState", null, null],
    ["command:roll", "roll", null],
    ["command:check", "roll", null],
    ["action:roll", "roll", null],
    ["command:combat", "combat", null],
    ["action:combat.state", null, null],
    ["command:help-gamemaster", null, null],
    ["action:language.adopt", null, null],
  ]);
});

test("the fake host refuses a command or an action that names an undeclared permission, and a permission declared twice", async () => {
  const fake = fakeContext({ users: [], gmRole: 0 });
  const refused = "requiresPermission 'roll' is not a registered plugin permission.";
  const answers = async () => "";
  const executes = async () => undefined;

  expect(() => fake.ctx.commands.register({ name: "roll", requiresPermission: "roll", executes: answers })).toThrow(refused);
  expect(() => fake.ctx.actions.register({ name: "roll", requiresPermission: "roll", executes })).toThrow(refused);
  expect([fake.commands.size, fake.actions.size]).toEqual([0, 0]);

  fake.ctx.permissions.register([{ key: "roll", name: "Roll dice" }]);
  fake.ctx.commands.register({ name: "roll", requiresPermission: "roll", executes: answers });
  expect(fake.commands.has("roll")).toBe(true);
  expect(() => fake.ctx.permissions.register([{ key: "roll", name: "Roll dice" }])).toThrow("Duplicate plugin permission 'roll'.");
});

test("the loaded plugin sends a secret roll to the owner and the holders of the game master role", async () => {
  const users = [
    { id: 1, roleIds: [1], name: "Owner" },
    { id: 2, roleIds: [5], name: "Gwen" },
    { id: 7, roleIds: [2], name: "Alice" },
  ];
  const fake = fakeContext({ users, gmRole: 5 });
  await onLoad(fake.ctx);

  await fake.commands.get("roll")!.executes({ ...invoker, source: "chat", channelId: 3 }, { term: "d20", secret: true });

  expect(fake.pushes.map((push) => (push.to === "users" ? push.userIds : []))).toEqual([[1, 2]]);
});

test("the loaded plugin marks the rolled skill for advancement on a dragon or a demon", async () => {
  const fake = fakeContext({ users: [{ id: 7, roleIds: [2] }], gmRole: 0 });
  await onLoad(fake.ctx);
  const inChannel: TInvokerContext = { ...invoker, channelId: 3 };
  const sneaking = { name: "Sneaking", attribute: "AGL", value: 12, trained: false, advancement: false };
  const character = (await fake.actions.get("char.create")!(inChannel, { name: "Ylva", skills: [sneaking] })) as CharacterView;

  // The loaded plugin rolls a fair die: 300 rolls without a 1 or a 20 have a chance of 0.9^300, about 2e-14.
  const dragonOrDemon = (outcome?: CheckOutcome) => outcome === "dragon" || outcome === "demon";
  let outcome: CheckOutcome | undefined;
  for (let tries = 0; tries < 300 && !dragonOrDemon(outcome); tries++) {
    outcome = ((await fake.actions.get("roll")!(inChannel, { kind: "skill", skillIndex: 0 })) as CheckResult).outcome;
  }

  const stored = JSON.parse(fake.stored.get(`char:${character.id}`)!) as Character;
  expect([dragonOrDemon(outcome), stored.skills[0]!.advancement]).toEqual([true, true]);
});

test("onUnload waits for character writes that are still running", async () => {
  const fake = fakeContext({ users: [{ id: 7, roleIds: [2] }], gmRole: 0, slowStorage: true });
  await onLoad(fake.ctx);
  const create = fake.actions.get("char.create")!(invoker, { name: "Ylva" });
  // Lets the action reach the write queue; its storage calls are still pending.
  await new Promise((resolve) => setImmediate(resolve));
  expect(fake.stored.size).toBe(0);

  await onUnload();

  expect(fake.stored.size).toBe(2);
  await create;
});
