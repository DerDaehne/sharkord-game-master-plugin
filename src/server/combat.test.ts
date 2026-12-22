import { expect, test } from "bun:test";
import type { TInvokerContext } from "@sharkord/plugin-sdk";
import { INITIATIVE_COMPONENT, type CombatArgs, type InitiativeProps } from "../contract";
import { registerCharacters } from "./characters";
import { registerCombat, trackerText } from "./combat";
import { MAX_NAME_LENGTH, type Combat } from "./combat-core";
import { fakeContext } from "./fake-context";
import { PLUGIN_PERMISSIONS } from "./rights";
import { createWriteQueue } from "./write-queue";

const GM_ROLE = 5;
const GM_ID = 1;
const CHANNEL = 3;
const VOICE = 10;
// 9 and 99 are prefixes of each other, so a loose id comparison would mix them up.
const PLAYER = 9;
const PLAYER_B = 99;

const gmInvoker: TInvokerContext = { userId: GM_ID, source: "chat", locale: "en", channelId: CHANNEL, currentVoiceChannelId: VOICE };
const playerInvoker: TInvokerContext = { userId: PLAYER, source: "chat", locale: "en", channelId: CHANNEL, currentVoiceChannelId: VOICE };

/** Always takes the first remaining option, so draws are the same on every run. */
const firstOption = () => 0;

async function setup(extraPlayers: number[] = []) {
  const users = [
    { id: GM_ID, roleIds: [GM_ROLE], name: "Gamemaster" },
    { id: PLAYER, roleIds: [2], name: "Nine" },
    { id: PLAYER_B, roleIds: [2], name: "Ninety-nine" },
    ...extraPlayers.map((id) => ({ id, roleIds: [2], name: `Extra ${id}` })),
  ];
  const voice = new Map([[VOICE, [GM_ID, PLAYER, PLAYER_B, ...extraPlayers]]]);
  const fake = fakeContext({ users, gmRole: GM_ROLE, voice });
  fake.ctx.permissions.register(PLUGIN_PERMISSIONS);
  const load = async () => {
    const characters = await registerCharacters(fake.ctx, createWriteQueue());
    registerCombat(fake.ctx, createWriteQueue(), characters, firstOption);
  };
  await load();
  const run = (invoker: TInvokerContext, args: CombatArgs) => fake.commands.get("combat")!.executes(invoker, args);
  const stored = () => JSON.parse(fake.stored.get(`combat:${CHANNEL}`) ?? "null") as (Combat & { messageId: number }) | null;
  const state = (channelId: unknown, invoker: Partial<TInvokerContext> = {}) =>
    fake.actions.get("combat.state")!({ ...playerInvoker, ...invoker }, { channelId }) as Promise<InitiativeProps | null>;
  const join = (userId: number, channelId = VOICE) => fake.events.get("user:joined_voice")!({ userId, channelId });
  const turnPushes = () => fake.pushes.filter(({ data }) => data.type === "yourTurn");
  const combatPushes = () => fake.pushes.filter(({ data }) => data.type === "combat");
  return { fake, run, stored, state, join, turnPushes, combatPushes, reload: load };
}

const turnHolder = (combat: Combat) => combat.participants[combat.current]!;

test("the combat command is ephemeral so errors and help stay with the game master", async () => {
  const { fake } = await setup();

  expect(fake.commands.get("combat")?.ephemeral).toBe(true);
});

test("a player cannot run any subcommand and nothing changes", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const before = fake.stored.get(`combat:${CHANNEL}`);
  const messagesBefore = JSON.stringify([...fake.messages]);

  for (const args of [{ sub: "start" }, { sub: "add", who: "Orc" }, { sub: "next" }, { sub: "swap", who: "1", with: "2" }, { sub: "end" }]) {
    await expect(run(playerInvoker, args)).rejects.toThrow(/COMBAT_NOT_GM/);
  }

  expect(fake.stored.get(`combat:${CHANNEL}`)).toBe(before);
  expect(JSON.stringify([...fake.messages])).toBe(messagesBefore);
  expect(stored()!.round).toBe(1);
});

test("a user the host does not know cannot run the command", async () => {
  const { run } = await setup();

  await expect(run({ ...gmInvoker, userId: 404 }, { sub: "start" })).rejects.toThrow(/COMBAT_NOT_GM/);
});

test("the server owner counts as game master even without the role", async () => {
  const { fake, run, stored } = await setup();
  const owner = { id: 2000, roleIds: [1], name: "Owner" };
  const known = fake.ctx.users.get;
  fake.ctx.users.get = async (userId: number) => (userId === 2000 ? owner : await known(userId)) as never;

  await run({ ...gmInvoker, userId: 2000 }, { sub: "start" });

  expect(stored()!.participants).toHaveLength(3);
});

test("start posts a pinned tracker in the invoker's channel with the voice users but not the game master", async () => {
  const { fake, run, stored } = await setup();

  await run(gmInvoker, { sub: "start" });

  expect([...fake.messages.values()]).toHaveLength(1);
  const message = fake.messages.get(1)!;
  expect(message.channelId).toBe(CHANNEL);
  expect(message.pinned).toBe(true);
  expect(message.components).toEqual([{ name: INITIATIVE_COMPONENT, props: { round: 1, current: 0, participants: stored()!.participants } }]);
  expect(stored()!.participants.map((participant) => participant.userId).sort()).toEqual([PLAYER, PLAYER_B]);
  expect(stored()!.messageId).toBe(1);
});

test("a player shows with the name of the active character, others with their display name", async () => {
  const { fake, run, stored } = await setup();
  await fake.actions.get("char.create")!({ userId: PLAYER, source: "api", locale: "en" }, { name: "Ylva" });

  await run(gmInvoker, { sub: "start" });

  const names = Object.fromEntries(stored()!.participants.map((participant) => [participant.userId, participant.name]));
  expect(names).toEqual({ [PLAYER]: "Ylva", [PLAYER_B]: "Ninety-nine" });
});

test("start without being in a voice channel is refused with help and posts nothing", async () => {
  const { fake, run, stored } = await setup();

  await expect(run({ ...gmInvoker, currentVoiceChannelId: undefined }, { sub: "start" })).rejects.toThrow(/COMBAT_NOT_IN_VOICE/);

  expect(fake.messages.size).toBe(0);
  expect(stored()).toBeNull();
});

test("start in a thread is refused and leaves no message", async () => {
  const { fake, run, stored } = await setup();

  await expect(run({ ...gmInvoker, parentMessageId: 77 }, { sub: "start" })).rejects.toThrow(/COMBAT_IN_THREAD/);

  expect(fake.messages.size).toBe(0);
  expect(stored()).toBeNull();
});

test("start while a combat runs is refused and leaves the combat and its message alone", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const before = fake.stored.get(`combat:${CHANNEL}`);

  await expect(run(gmInvoker, { sub: "start" })).rejects.toThrow(/COMBAT_RUNNING/);

  expect(fake.messages.size).toBe(1);
  expect(fake.stored.get(`combat:${CHANNEL}`)).toBe(before);
});

test("more than 10 participants cannot start: hint, no message, no state", async () => {
  const { fake, run, stored } = await setup([100, 101, 102, 103, 104, 105, 106, 107, 108]);

  await expect(run(gmInvoker, { sub: "start" })).rejects.toThrow(/COMBAT_TOO_MANY.*10/);

  expect(fake.messages.size).toBe(0);
  expect(stored()).toBeNull();
});

test("exactly 10 participants start, and add then refuses the 11th without changing the state", async () => {
  const { fake, run, stored } = await setup([100, 101, 102, 103, 104, 105, 106, 107]);
  await run(gmInvoker, { sub: "start" });
  expect(stored()!.participants).toHaveLength(10);
  const before = fake.stored.get(`combat:${CHANNEL}`);

  await expect(run(gmInvoker, { sub: "add", who: "Orc" })).rejects.toThrow(/COMBAT_TOO_MANY/);

  expect(fake.stored.get(`combat:${CHANNEL}`)).toBe(before);
});

test("next edits the text to name whose turn it is now and moves the tracker on", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const [first, second] = stored()!.participants;
  expect(fake.messages.get(1)!.content).toContain(`${first!.name} is up`);

  await run(gmInvoker, { sub: "next" });

  const message = fake.messages.get(1)!;
  expect(message.edits).toBe(1);
  expect(message.content).toBe(`<p><strong>Initiative</strong>, round 1: ${second!.name} is up</p>`);
  expect((message.components as { props: { current: number } }[])[0]!.props.current).toBe(1);
  expect(stored()!.current).toBe(1);
});

test("the message text is one line with the round and whose turn it is", () => {
  const combat: Combat = { round: 2, current: 1, participants: [{ name: "Asta", card: 3 }, { name: "Brann", card: 8 }] };

  expect(trackerText(combat, "en")).toBe("<p><strong>Initiative</strong>, round 2: Brann is up</p>");
});

test("a name with markup is escaped in the message text", () => {
  const combat: Combat = { round: 1, current: 0, participants: [{ name: "<b>Orc", card: 3 }] };

  expect(trackerText(combat, "en")).toContain("&lt;b&gt;Orc is up");
});

test("every subcommand answers the game master with what it did", async () => {
  const { run, stored } = await setup();

  expect(await run(gmInvoker, { sub: "start" })).toBe(`Combat started. Round 1: ${turnHolder(stored()!).name} is up`);
  // The orc takes the lowest free card, so the goblin's card is not the first one in the order.
  await run(gmInvoker, { sub: "add", who: "Orc" });
  const answerToAdd = await run(gmInvoker, { sub: "add", who: "Goblin_Chief" });
  const goblin = stored()!.participants.find((participant) => participant.name === "Goblin Chief")!;
  expect(answerToAdd).toBe(`Added Goblin Chief with card ${goblin.card}`);
  const [first, second] = stored()!.participants;
  expect(await run(gmInvoker, { sub: "swap", who: "1", with: "2" })).toBe(`Swapped the cards of ${first!.name} and ${second!.name}`);
  expect(await run(gmInvoker, { sub: "next" })).toBe(`Round 1: ${turnHolder(stored()!).name} is up`);
  expect(await run(gmInvoker, { sub: "end" })).toBe("Combat over after 1 round");
});

test("a game master who chose German gets every answer in German, whatever the server's language", async () => {
  const { fake, run, stored } = await setup();
  fake.userData.set(GM_ID, { language: "de" });

  expect(await run(gmInvoker, { sub: "start" })).toBe(`Kampf begonnen. Runde 1: ${turnHolder(stored()!).name} ist dran`);
  const answerToAdd = await run(gmInvoker, { sub: "add", who: "Goblin_Chief" });
  const goblin = stored()!.participants.find((participant) => participant.name === "Goblin Chief")!;
  expect(answerToAdd).toBe(`Goblin Chief mit Karte ${goblin.card} hinzugefügt`);
  const [first, second] = stored()!.participants;
  expect(await run(gmInvoker, { sub: "swap", who: "1", with: "2" })).toBe(`Karten von ${first!.name} und ${second!.name} getauscht`);
  expect(await run(gmInvoker, { sub: "next" })).toBe(`Runde 1: ${turnHolder(stored()!).name} ist dran`);
  expect(await run(gmInvoker, { sub: "next" })).toBe(`Runde 1: ${turnHolder(stored()!).name} ist dran`);
  expect(await run(gmInvoker, { sub: "next" })).toBe(`Runde 2: ${turnHolder(stored()!).name} ist dran`);
  expect(await run(gmInvoker, { sub: "end" })).toBe("Kampf nach 2 Runden beendet");
});

test("on a server set to German the tracker and its end read German for an English game master, who gets the answers in English", async () => {
  const { fake, run, stored } = await setup();
  fake.settings.language = "de";
  fake.userData.set(GM_ID, { language: "en" });

  const answer = await run(gmInvoker, { sub: "start" });
  const first = turnHolder(stored()!).name;
  const started = fake.messages.get(1)!.content;
  await run(gmInvoker, { sub: "next" });
  const second = turnHolder(stored()!).name;
  const next = fake.messages.get(1)!.content;
  await run(gmInvoker, { sub: "end" });

  expect([started, next, fake.messages.get(1)!.content]).toEqual([
    `<p><strong>Initiative</strong>, Runde 1: ${first} ist dran</p>`,
    `<p><strong>Initiative</strong>, Runde 1: ${second} ist dran</p>`,
    "<p><strong>Initiative</strong>, Kampf nach 1 Runde beendet</p>",
  ]);
  expect(answer).toBe(`Combat started. Round 1: ${first} is up`);
});

test("on a server set to English the tracker reads English for a German game master, and a change of the setting shows at the next turn", async () => {
  const { fake, run, stored } = await setup();
  fake.userData.set(GM_ID, { language: "de" });
  await run(gmInvoker, { sub: "start" });
  const started = fake.messages.get(1)!.content;

  fake.settings.language = "de";
  await run(gmInvoker, { sub: "next" });

  expect([started, fake.messages.get(1)!.content]).toEqual([
    `<p><strong>Initiative</strong>, round 1: ${stored()!.participants[0]!.name} is up</p>`,
    `<p><strong>Initiative</strong>, Runde 1: ${turnHolder(stored()!).name} ist dran</p>`,
  ]);
});

test("the German end of a one-round combat counts one round", async () => {
  const { fake, run } = await setup();
  fake.userData.set(GM_ID, { language: "de" });
  fake.settings.language = "en";
  await run(gmInvoker, { sub: "start" });

  expect(await run(gmInvoker, { sub: "end" })).toBe("Kampf nach 1 Runde beendet");
});

test("start and next push the turn only to the player whose turn it is, never to the other one", async () => {
  const { fake, run, stored, turnPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  const starter = turnHolder(stored()!);
  expect(turnPushes()).toEqual([{ to: "users", userIds: [starter.userId!], data: { type: "yourTurn", channelId: CHANNEL, name: starter.name } }]);
  fake.pushes.length = 0;
  const second = stored()!.participants[1]!;
  const first = stored()!.participants[0]!;

  await run(gmInvoker, { sub: "next" });
  expect(turnPushes()).toEqual([{ to: "users", userIds: [second.userId!], data: { type: "yourTurn", channelId: CHANNEL, name: second.name } }]);

  await run(gmInvoker, { sub: "next" });
  const wrapped = stored()!;
  expect(turnPushes()).toHaveLength(2);
  expect(turnPushes()[1]).toEqual({ to: "users", userIds: [turnHolder(wrapped).userId!], data: { type: "yourTurn", channelId: CHANNEL, name: turnHolder(wrapped).name } });
  expect(new Set([first.userId, second.userId])).toEqual(new Set([PLAYER, PLAYER_B]));
});

test("next onto an NPC pushes the turn to nobody", async () => {
  const { run, stored, turnPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  await run(gmInvoker, { sub: "add", who: "Orc" });
  const turns = stored()!.participants.length;
  const before = turnPushes().length;

  for (let step = 0; step < turns; step++) await run(gmInvoker, { sub: "next" });

  const npcTurns = turns - 2;
  expect(npcTurns).toBe(1);
  expect(turnPushes().length - before).toBe(turns - npcTurns);
  expect(turnPushes().every((push) => push.to === "users" && push.userIds.length === 1)).toBe(true);
});

test("a failing push does not undo the turn", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  fake.ctx.push.toUser = () => {
    throw new Error("push down");
  };

  await run(gmInvoker, { sub: "next" });

  expect(stored()!.current).toBe(1);
  expect(fake.errors.join()).toContain("push down");
});

test("the answers after a new round name that round and the end counts every round", async () => {
  const { run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  await run(gmInvoker, { sub: "next" });

  expect(await run(gmInvoker, { sub: "next" })).toBe(`Round 2: ${turnHolder(stored()!).name} is up`);
  expect(await run(gmInvoker, { sub: "end" })).toBe("Combat over after 2 rounds");
});

test("a new round after the last participant redraws and counts up in the text", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });

  await run(gmInvoker, { sub: "next" });
  await run(gmInvoker, { sub: "next" });

  const combat = stored()!;
  expect(combat.round).toBe(2);
  expect(combat.current).toBe(0);
  expect(new Set(combat.participants.map((participant) => participant.card)).size).toBe(2);
  const message = fake.messages.get(1)!;
  expect(message.edits).toBe(2);
  expect(message.content).toContain("round 2");
});

test("swap exchanges two cards and sorts again, the text stays as the turn does; bad numbers change nothing", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const [first, second] = stored()!.participants;
  const before = fake.stored.get(`combat:${CHANNEL}`);

  for (const args of [{ who: "0", with: "1" }, { who: "1", with: "3" }, { who: "x", with: "1" }, { who: "1", with: "1" }, { who: "1" }]) {
    await expect(run(gmInvoker, { sub: "swap", ...args })).rejects.toThrow(/COMBAT_/);
  }
  expect(fake.stored.get(`combat:${CHANNEL}`)).toBe(before);

  await run(gmInvoker, { sub: "swap", who: "1", with: "2" });

  const swapped = stored()!.participants;
  expect(swapped.map((participant) => participant.userId)).toEqual([second!.userId, first!.userId]);
  expect(swapped.map((participant) => participant.card)).toEqual([first!.card, second!.card]);
  expect(fake.messages.get(1)!.edits).toBe(0);
});

test("add puts a named NPC into the order, with underscores read as spaces, and leaves the text as the turn stays", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });

  await run(gmInvoker, { sub: "add", who: "Goblin_Chief" });

  const npc = stored()!.participants.find((participant) => participant.userId === undefined)!;
  expect(npc.name).toBe("Goblin Chief");
  expect(stored()!.participants).toHaveLength(3);
  const message = fake.messages.get(1)!;
  const shown = (message.components as { props: { participants: { name: string }[] } }[])[0]!.props.participants;
  expect(shown.map((participant) => participant.name)).toContain("Goblin Chief");
  expect(message.edits).toBe(0);
});

test("add refuses an empty or overlong name", async () => {
  const { run } = await setup();
  await run(gmInvoker, { sub: "start" });

  await expect(run(gmInvoker, { sub: "add" })).rejects.toThrow(/COMBAT_BAD_NAME/);
  await expect(run(gmInvoker, { sub: "add", who: "x".repeat(41) })).rejects.toThrow(/COMBAT_BAD_NAME/);
});

test("add and swap in a running combat tell nobody that it is their turn", async () => {
  const { fake, run, turnPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  fake.pushes.length = 0;

  await run(gmInvoker, { sub: "add", who: "Orc" });
  await run(gmInvoker, { sub: "swap", who: "1", with: "2" });

  expect(turnPushes()).toEqual([]);
});

test("start, add, next and swap each push the combat once to the voice channel of the start, and end pushes null, wherever the game master is by then", async () => {
  const { fake, run, stored, state } = await setup();
  const elsewhere = { ...gmInvoker, currentVoiceChannelId: undefined };
  // With three participants the third next begins a new round.
  const steps: CombatArgs[] = [{ sub: "start" }, { sub: "add", who: "Orc" }, { sub: "next" }, { sub: "swap", who: "1", with: "3" }, { sub: "next" }, { sub: "next" }, { sub: "next" }];

  for (const args of steps) {
    fake.pushes.length = 0;
    await run(args.sub === "start" ? gmInvoker : elsewhere, args);
    const { round, current, participants } = stored()!;
    const combat = { round, current, participants };
    expect(fake.pushes.filter(({ data }) => data.type === "combat")).toEqual([{ to: "voice", channelId: VOICE, data: { type: "combat", channelId: VOICE, combat } }]);
    expect(await state(VOICE)).toEqual(combat);
  }
  expect([stored()!.round, stored()!.participants.length]).toEqual([2, 3]);
  fake.pushes.length = 0;
  await run(elsewhere, { sub: "end" });

  expect(fake.pushes).toEqual([{ to: "voice", channelId: VOICE, data: { type: "combat", channelId: VOICE, combat: null } }]);
  expect(await state(VOICE)).toBeNull();
});

test("a combat started in the voice channel's own chat is pushed there", async () => {
  const { run, combatPushes } = await setup();

  await run({ ...gmInvoker, channelId: VOICE }, { sub: "start" });

  expect(combatPushes().map((push) => push.to === "voice" && push.channelId)).toEqual([VOICE]);
});

test("a failing combat push is logged and leaves the change in place", async () => {
  const { fake, run, stored, turnPushes } = await setup();
  fake.ctx.push.toVoiceChannel = () => {
    throw new Error("voice push down");
  };

  await run(gmInvoker, { sub: "start" });
  await run(gmInvoker, { sub: "next" });

  expect(stored()!.current).toBe(1);
  expect(turnPushes()).toHaveLength(2);
  expect(fake.errors.filter((error) => error.includes("voice push down"))).toHaveLength(2);
});

test("combat.state answers only who is in that voice channel, in the caller's language", async () => {
  const { fake, run, state } = await setup();
  await run(gmInvoker, { sub: "start" });
  const refusal = async (channelId: unknown, invoker: Partial<TInvokerContext> = {}) =>
    ((await state(channelId, invoker).catch((thrown) => thrown)) as Error).message;

  expect(await refusal(VOICE, { currentVoiceChannelId: undefined })).toBe("You are not connected to this voice channel.");
  expect(await refusal(VOICE, { currentVoiceChannelId: 11 })).toBe("You are not connected to this voice channel.");
  // The game master gets no exception, and the tracker's text channel is no voice channel.
  expect(await refusal(VOICE, { userId: GM_ID, currentVoiceChannelId: 11 })).toBe("You are not connected to this voice channel.");
  expect(await refusal(CHANNEL)).toBe("You are not connected to this voice channel.");
  expect(await refusal(undefined, { currentVoiceChannelId: undefined })).toBe("channelId: Must be a whole number.");
  fake.userData.set(PLAYER, { language: "de" });
  expect(await refusal(VOICE, { currentVoiceChannelId: 11 })).toBe("Du bist nicht mit diesem Voice-Kanal verbunden.");
});

test("a combat stored without a voice channel is shown to no client, and next and end still work on it", async () => {
  const { fake, run, stored, state, combatPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  const { voiceChannelId: _voice, updatedAt: _changed, ...old } = stored() as Combat & { messageId: number; voiceChannelId?: number; updatedAt?: number };
  fake.stored.set(`combat:${CHANNEL}`, JSON.stringify(old));
  fake.pushes.length = 0;

  expect(await state(VOICE)).toBeNull();
  await run(gmInvoker, { sub: "next" });
  expect(stored()!.current).toBe(1);
  expect(await state(VOICE)).toBeNull();
  await run(gmInvoker, { sub: "end" });

  expect(stored()).toBeNull();
  expect(combatPushes()).toEqual([]);
  expect(fake.errors).toEqual([]);
});

/** Two combats of the same voice channel, told apart by their NPC: "Orc" in CHANNEL, then "Troll" in channel 4. */
async function setupTwoCombats() {
  const test = await setup();
  const second = { ...gmInvoker, channelId: 4 };
  await test.run(gmInvoker, { sub: "start" });
  await test.run(gmInvoker, { sub: "add", who: "Orc" });
  await test.run(second, { sub: "start" });
  await test.run(second, { sub: "add", who: "Troll" });
  const npc = (combat: InitiativeProps | null) => combat && combat.participants.find(({ userId }) => userId === undefined)!.name;
  const shown = async () => npc(await test.state(VOICE));
  const lastPushed = () => {
    const data = test.combatPushes().at(-1)!.data;
    return data.type === "combat" ? npc(data.combat) : undefined;
  };
  return { ...test, second, shown, lastPushed };
}

test("of two combats in one voice channel the last changed one counts, after its end the other, then none", async () => {
  const { run, second, shown, lastPushed } = await setupTwoCombats();
  expect([await shown(), lastPushed()]).toEqual(["Troll", "Troll"]);

  await run(gmInvoker, { sub: "next" });
  expect([await shown(), lastPushed()]).toEqual(["Orc", "Orc"]);
  await run(gmInvoker, { sub: "end" });
  expect([await shown(), lastPushed()]).toEqual(["Troll", "Troll"]);
  await run(second, { sub: "end" });

  expect([await shown(), lastPushed()]).toEqual([null, null]);
});

test("ending the combat that was changed earlier keeps the other one shown", async () => {
  const { run, shown, lastPushed } = await setupTwoCombats();

  await run(gmInvoker, { sub: "end" });

  expect([await shown(), lastPushed()]).toEqual(["Troll", "Troll"]);
});

/** The next read of the combats answers late, with what was stored when it was asked. */
function slowNextList({ ctx }: Awaited<ReturnType<typeof setup>>["fake"]) {
  const list = ctx.storage.list;
  ctx.storage.list = (async (options: never) => {
    ctx.storage.list = list;
    const entries = await list(options);
    await Bun.sleep(20);
    return entries;
  }) as typeof list;
}

test("when two combats of one voice channel change at once, the last push is what combat.state answers", async () => {
  const { fake, run, second, state, combatPushes } = await setupTwoCombats();
  slowNextList(fake);

  await Promise.all([run(gmInvoker, { sub: "end" }), run(second, { sub: "next" })]);

  expect(combatPushes().at(-1)!.data).toEqual({ type: "combat", channelId: VOICE, combat: await state(VOICE) });
});

test("joining the voice channel pushes the running combat there once, beside the joiner's public state", async () => {
  const { fake, run, stored, join } = await setup();
  await run(gmInvoker, { sub: "start" });
  await run(gmInvoker, { sub: "next" });
  const { round, current, participants } = stored()!;
  fake.pushes.length = 0;

  await join(PLAYER);

  const inOrder = fake.pushes.toSorted((a, b) => a.data.type.localeCompare(b.data.type));
  expect(inOrder).toEqual([
    { to: "voice", channelId: VOICE, data: { type: "combat", channelId: VOICE, combat: { round, current, participants } } },
    { to: "voice", channelId: VOICE, data: { type: "voiceState", userId: PLAYER, state: null } },
  ]);
});

test("a player who joins again after a lost connection is told that the combat ended meanwhile", async () => {
  const { fake, run, join, combatPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  await run(gmInvoker, { sub: "end" });
  fake.pushes.length = 0;

  await join(PLAYER);

  expect(combatPushes()).toEqual([{ to: "voice", channelId: VOICE, data: { type: "combat", channelId: VOICE, combat: null } }]);
});

test("joining another voice channel pushes that channel's combat, not this one's", async () => {
  const { fake, run, join, combatPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  fake.pushes.length = 0;

  await join(PLAYER, 11);

  expect(combatPushes()).toEqual([{ to: "voice", channelId: 11, data: { type: "combat", channelId: 11, combat: null } }]);
});

test("when a player joins while the turn moves on, the last push is what combat.state answers", async () => {
  const { fake, run, state, join, combatPushes } = await setup();
  await run(gmInvoker, { sub: "start" });
  slowNextList(fake);

  await Promise.all([join(PLAYER), run(gmInvoker, { sub: "next" })]);

  expect((await state(VOICE))!.current).toBe(1);
  expect(combatPushes().at(-1)!.data).toEqual({ type: "combat", channelId: VOICE, combat: await state(VOICE) });
});

test("a combat in another voice channel is not shown in this one", async () => {
  const { fake, run, state } = await setup();
  fake.voice.set(11, [GM_ID, PLAYER_B]);

  await run({ ...gmInvoker, currentVoiceChannelId: 11 }, { sub: "start" });

  expect(await state(VOICE)).toBeNull();
  expect((await state(11, { currentVoiceChannelId: 11 }))!.participants.map(({ userId }) => userId)).toEqual([PLAYER_B]);
});

test("a combat whose text channel was deleted, where nobody can end it, is no longer shown", async () => {
  const { fake, run, state } = await setup();
  await run(gmInvoker, { sub: "start" });
  expect(await state(VOICE)).not.toBeNull();

  fake.ctx.channels.get = async () => undefined;

  expect(await state(VOICE)).toBeNull();
});

test("add accepts a name of exactly the maximum length and refuses one character more", async () => {
  const { run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const longest = "x".repeat(MAX_NAME_LENGTH);

  await run(gmInvoker, { sub: "add", who: longest });
  expect(stored()!.participants.map((participant) => participant.name)).toContain(longest);

  await expect(run(gmInvoker, { sub: "add", who: longest + "x" })).rejects.toThrow(/COMBAT_BAD_NAME/);
});

test("subcommands other than start say that no combat runs when none does", async () => {
  const { run } = await setup();

  for (const args of [{ sub: "add", who: "Orc" }, { sub: "next" }, { sub: "swap", who: "1", with: "2" }, { sub: "end" }]) {
    await expect(run(gmInvoker, args)).rejects.toThrow(/COMBAT_NOT_RUNNING/);
  }
});

test("an unknown subcommand and too many words are refused with help", async () => {
  const { run } = await setup();

  await expect(run(gmInvoker, { sub: "fight" })).rejects.toThrow(/COMBAT_BAD_SUBCOMMAND/);
  await expect(run(gmInvoker, { sub: "toString" })).rejects.toThrow(/COMBAT_BAD_SUBCOMMAND/);
  await expect(run(gmInvoker, { sub: "add", who: "Goblin", with: "Chief" })).rejects.toThrow(/COMBAT_TOO_MANY_WORDS/);
  await expect(run(gmInvoker, { sub: "swap", who: "1", with: "2", extra: "3" })).rejects.toThrow(/COMBAT_TOO_MANY_WORDS/);
  await expect(run(gmInvoker, { sub: "next", who: "1" })).rejects.toThrow(/COMBAT_TOO_MANY_WORDS/);
  await expect(run(gmInvoker, { sub: "end", who: "now" })).rejects.toThrow(/COMBAT_TOO_MANY_WORDS/);
});

test("start with names is refused with the voice channel and add hint, and changes nothing", async () => {
  const { fake, run, stored } = await setup();

  for (const args of [{ sub: "start", who: "Goblin" }, { sub: "start", who: "Goblin", with: "Chief", extra: "Orc" }, { sub: "start", extra: "Orc" }]) {
    const error = (await run(gmInvoker, args).catch((thrown) => thrown)) as Error;
    expect(error.message).toMatch(/^COMBAT_START_TAKES_NO_NAMES/);
    expect(error.message).toMatch(/voice channel/);
    expect(error.message).toMatch(/game master does not count/);
    expect(error.message).toContain("/combat, sub = add, who = <name>.");
  }

  expect(fake.messages.size).toBe(0);
  expect(stored()).toBeNull();
});

test("start with nobody but the game master in voice says the game master does not count and add comes after start", async () => {
  const { fake, run, stored } = await setup();
  fake.voice.set(VOICE, [GM_ID]);

  const error = (await run(gmInvoker, { sub: "start" }).catch((thrown) => thrown)) as Error;

  expect(error.message).toMatch(/^COMBAT_NO_PARTICIPANTS/);
  expect(error.message).toMatch(/game master does not count/);
  expect(error.message).toContain("/combat, sub = add, who = <name> (add works only after start)");
  expect(fake.messages.size).toBe(0);
  expect(stored()).toBeNull();
});

test("the combat arguments are named for what goes in them and tell that start takes no names", async () => {
  const { fake } = await setup();

  const args = (fake.commands.get("combat") as unknown as { args: { name: string; description: string }[] }).args;

  expect(args.map((arg) => arg.name)).toEqual(["sub", "who", "with", "extra"]);
  expect(args.find((arg) => arg.name === "sub")!.description).toMatch(/start takes no names/);
  expect(args.find((arg) => arg.name === "who")!.description).toMatch(/add: the name.*only after start/);
  expect(args.find((arg) => arg.name === "extra")!.description).toStartWith("Leave empty");
});

test("the combat survives a plugin reload and next keeps working", async () => {
  const { fake, run, reload, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const before = fake.stored.get(`combat:${CHANNEL}`);

  await reload();
  expect(fake.stored.get(`combat:${CHANNEL}`)).toBe(before);
  await run(gmInvoker, { sub: "next" });

  expect(stored()!.current).toBe(1);
});

test("a deleted tracker is replaced by a new pinned one on next, the combat kept", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  const order = stored()!.participants;
  await fake.ctx.messages.delete(1);

  await run(gmInvoker, { sub: "next" });

  const replacement = fake.messages.get(2)!;
  expect(replacement.pinned).toBe(true);
  expect(replacement.channelId).toBe(CHANNEL);
  expect(stored()!.messageId).toBe(2);
  expect(stored()!.participants).toEqual(order);
  expect(stored()!.current).toBe(1);
});

test("a tracker replaced from inside a thread is still posted to the channel, not the thread", async () => {
  const { fake, run } = await setup();
  await run(gmInvoker, { sub: "start" });
  await fake.ctx.messages.delete(1);

  await run({ ...gmInvoker, parentMessageId: 77 }, { sub: "next" });

  expect(fake.messages.get(2)!.parentMessageId).toBeUndefined();
  expect(fake.messages.get(2)!.pinned).toBe(true);
});

test("end closes the tracker, unpins it and forgets the combat so a new one can start", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });

  await run(gmInvoker, { sub: "end" });

  const message = fake.messages.get(1)!;
  expect(message.pinned).toBe(false);
  expect(message.components).toBeNull();
  expect(message.content).toContain("combat over after 1 round");
  expect(stored()).toBeNull();
  await run(gmInvoker, { sub: "start" });
  expect(fake.messages.size).toBe(2);
});

test("end still forgets the combat when its tracker message is gone", async () => {
  const { fake, run, stored } = await setup();
  await run(gmInvoker, { sub: "start" });
  await fake.ctx.messages.delete(1);

  await run(gmInvoker, { sub: "end" });

  expect(stored()).toBeNull();
  expect(fake.errors.join()).toContain("Could not close the tracker");
});

test("two combats in different channels are independent", async () => {
  const { fake, run } = await setup();
  await run(gmInvoker, { sub: "start" });

  await run({ ...gmInvoker, channelId: 4 }, { sub: "start" });
  await run({ ...gmInvoker, channelId: 4 }, { sub: "next" });

  expect(JSON.parse(fake.stored.get("combat:3")!).current).toBe(0);
  expect(JSON.parse(fake.stored.get("combat:4")!).current).toBe(1);
});

test("simultaneous next calls each move the turn once", async () => {
  const { run, stored } = await setup([100, 101]);
  await run(gmInvoker, { sub: "start" });

  await Promise.all([run(gmInvoker, { sub: "next" }), run(gmInvoker, { sub: "next" })]);

  expect(stored()!.current).toBe(2);
});

test("every command error reads CODE: Sentence. with the agreed wording", async () => {
  const { run } = await setup();
  const help = "Fill in sub: start, add (with who = name), next, swap (who and with = positions) or end.";
  const seen: Record<string, string> = {};
  const note = async (invoker: TInvokerContext, args: CombatArgs) => {
    const message = ((await run(invoker, args).catch((thrown) => thrown)) as Error).message;
    seen[message.slice(0, message.indexOf(":"))] = message;
  };

  await note(playerInvoker, { sub: "start" });
  await note({ ...gmInvoker, channelId: undefined }, { sub: "start" });
  await note(gmInvoker, { sub: "fight" });
  await note(gmInvoker, { sub: "start", who: "Goblin" });
  await note(gmInvoker, { sub: "add", who: "Goblin", with: "Chief" });
  await note({ ...gmInvoker, parentMessageId: 77 }, { sub: "start" });
  await note(gmInvoker, { sub: "next" });
  await note({ ...gmInvoker, currentVoiceChannelId: undefined }, { sub: "start" });
  await run(gmInvoker, { sub: "start" });
  await note(gmInvoker, { sub: "start" });
  await note(gmInvoker, { sub: "add" });

  expect(seen).toEqual({
    COMBAT_NOT_GM: "COMBAT_NOT_GM: Only the game master controls the combat.",
    COMBAT_NO_CHANNEL: "COMBAT_NO_CHANNEL: No channel is open. Open a text channel and try again.",
    COMBAT_BAD_SUBCOMMAND: `COMBAT_BAD_SUBCOMMAND: Unknown subcommand. ${help}`,
    COMBAT_START_TAKES_NO_NAMES:
      "COMBAT_START_TAKES_NO_NAMES: Start takes no names: it adds everyone in your voice channel (the game master does not count). Add opponents and NPCs afterwards with /combat, sub = add, who = <name>.",
    COMBAT_TOO_MANY_WORDS: `COMBAT_TOO_MANY_WORDS: Too many words for add. ${help} Write a name with spaces using underscores.`,
    COMBAT_IN_THREAD: "COMBAT_IN_THREAD: A thread message cannot be pinned. Start the combat in the channel, not in a thread.",
    COMBAT_NOT_RUNNING: "COMBAT_NOT_RUNNING: No combat is running in this channel. Start one: /combat, sub = start.",
    COMBAT_NOT_IN_VOICE: "COMBAT_NOT_IN_VOICE: Join the voice channel of your players first. The combat starts with the people in it.",
    COMBAT_RUNNING: "COMBAT_RUNNING: A combat is already running in this channel. End it first: /combat, sub = end.",
    COMBAT_BAD_NAME: `COMBAT_BAD_NAME: A name needs 1 to ${MAX_NAME_LENGTH} characters, e.g. who = Goblin_Chief.`,
  });
  for (const message of Object.values(seen)) expect(/^[A-Z_]+: [A-Z].*\.$/.test(message)).toBe(true);
});

test("a combat whose text channel was deleted leaves the other one in the voice channel shown", async () => {
  const { fake, shown } = await setupTwoCombats();
  const get = fake.ctx.channels.get;
  fake.ctx.channels.get = (async (id: number) => (id === 4 ? undefined : get(id))) as typeof get;

  expect(await shown()).toBe("Orc");
});
