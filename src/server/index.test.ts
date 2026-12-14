import { expect, test } from "bun:test";
import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { onLoad } from "./index";

type ActionHandler = (invoker: TInvokerContext, payload: unknown) => Promise<unknown>;

function fakeContext() {
  const actions = new Map<string, ActionHandler>();
  const ui = { enabled: false };
  const ctx = {
    actions: {
      register: (action: { name: string; executes: ActionHandler }) => actions.set(action.name, action.executes),
    },
    commands: { register: () => {} },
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
  const { ctx, actions } = fakeContext();
  expect(actions.has("ping")).toBe(false);

  await onLoad(ctx);

  const ping = actions.get("ping");
  expect(ping).toBeDefined();
  expect(await ping!(invoker, undefined)).toBe("pong");
});

test("onLoad enables the plugin UI so its pages render", async () => {
  const { ctx, ui } = fakeContext();
  expect(ui.enabled).toBe(false);

  await onLoad(ctx);

  expect(ui.enabled).toBe(true);
});
