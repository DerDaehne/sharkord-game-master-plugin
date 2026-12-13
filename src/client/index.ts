import type { TPluginPages } from "@sharkord/plugin-sdk/client";
import { DragonbanePage } from "./dragonbane-page";

export const pages: TPluginPages = [{ id: "dragonbane", label: "Dragonbane", component: DragonbanePage }];
