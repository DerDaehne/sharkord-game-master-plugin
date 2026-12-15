import { expect, test } from "bun:test";
import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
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
