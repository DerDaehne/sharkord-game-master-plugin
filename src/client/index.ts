import { PluginSlot } from "@sharkord/plugin-sdk";
import type { TPluginComponentsMapBySlotId, TPluginMessageComponentsMap, TPluginPages } from "@sharkord/plugin-sdk/client";
import { CHECK_ROLL_COMPONENT, DICE_ROLL_COMPONENT, INITIATIVE_COMPONENT } from "../contract";
import { CheckRoll, DiceRoll } from "./dice-roll";
import { DragonbanePage } from "./dragonbane-page";
import { GmPage } from "./gm-page";
import { InitiativeTracker } from "./initiative-tracker";
import { SecretRolls } from "./secret-rolls";
import { TurnNotifier } from "./turn-notifier";
import { VoiceCardBadge, VoiceRowHp } from "./voice-badges";
import { VoiceSheet } from "./voice-sheet";

export const pages: TPluginPages = [
  { id: "dragonbane", label: "Dragonbane", component: DragonbanePage },
  { id: "gm", label: "GM", component: GmPage },
];

export const messageComponents: TPluginMessageComponentsMap = {
  [DICE_ROLL_COMPONENT]: DiceRoll,
  [CHECK_ROLL_COMPONENT]: CheckRoll,
  [INITIATIVE_COMPONENT]: InitiativeTracker,
};

export const components: TPluginComponentsMapBySlotId = {
  [PluginSlot.TOPBAR_RIGHT]: [TurnNotifier, SecretRolls],
  [PluginSlot.VOICE_USER_CARD]: [VoiceCardBadge],
  [PluginSlot.VOICE_USER_ROW]: [VoiceRowHp],
  [PluginSlot.VOICE_CONTROLS]: [VoiceSheet],
};
