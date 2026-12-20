import type { PluginContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { isLanguage, type Language } from "../texts";

type Context = PluginContext<GameMasterContract>;

/** The server's language, for what everyone reads, and each caller's, for what only the caller reads. */
export type Languages = {
  server: () => Language;
  /** the caller's stored choice, else the server's language; read only when a text for the caller arises */
  ofCaller: (userId: number) => Promise<Language>;
};

/** `setting` reads the admin's choice; anything but a language counts as English. */
export function languagesOf(ctx: Context, setting: () => unknown): Languages {
  const server = (): Language => {
    const value = setting();
    return isLanguage(value) ? value : "en";
  };
  const ofCaller = async (userId: number): Promise<Language> => {
    // Any client may write any value here, so only a language counts as a choice.
    const { language } = await ctx.userData.get(userId);
    return isLanguage(language) ? language : server();
  };
  return { server, ofCaller };
}
