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

test("the loaded plugin sends a secret roll to the owner and the holders of the game master role", async () => {
  const users = [
    { id: 1, roleIds: [1], name: "Owner" },
    { id: 2, roleIds: [5], name: "Gwen" },
    { id: 7, roleIds: [2], name: "Alice" },
  ];
  const fake = fakeContext({ users, gmRole: 5 });
  await onLoad(fake.ctx);

  await fake.commands.get("db-roll")!.executes({ ...invoker, source: "chat", channelId: 3 }, { term: "d20", secret: true });

  expect(fake.pushes.map((push) => (push.to === "users" ? push.userIds : []))).toEqual([[1, 2]]);
});

test("the loaded plugin marks the rolled skill for advancement on a dragon or a demon", async () => {
  const fake = fakeContext({ users: [{ id: 7, roleIds: [2] }], gmRole: 0 });
  const permissions = { userCan: async () => true, userCanInChannel: async () => true };
  await onLoad({ ...fake.ctx, permissions } as unknown as PluginContext<GameMasterContract>);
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
