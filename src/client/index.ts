import type { TPluginMessageComponentsMap, TPluginPages } from "@sharkord/plugin-sdk/client";
import { DICE_ROLL_COMPONENT } from "../contract";
import { DiceRoll } from "./dice-roll";
import { DragonbanePage } from "./dragonbane-page";

export const pages: TPluginPages = [{ id: "dragonbane", label: "Dragonbane", component: DragonbanePage }];

export const messageComponents: TPluginMessageComponentsMap = { [DICE_ROLL_COMPONENT]: DiceRoll };
