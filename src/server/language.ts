import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { isLanguage, TextError, type Language } from "../texts";

type Context = PluginContext<GameMasterContract>;
type Executes<I, R> = (invoker: TInvokerContext, input: I) => Promise<R>;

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

/**
 * `executes` with each refusal of the plugin's own worded in the caller's language, the one place an
 * action or command translates; the host's errors and unexpected ones pass as they were thrown.
 */
export function inCallerLanguage<I, R>(languages: Languages, executes: Executes<I, R>): Executes<I, R> {
  return async (invoker, input) => {
    try {
      return await executes(invoker, input);
    } catch (error) {
      // The same object goes on, so its class and prefix stay for whoever catches it next.
      if (error instanceof TextError) error.message = error.textIn(await languages.ofCaller(invoker.userId));
      throw error;
    }
  };
}

/** A command's answer, made once the caller's language is known. */
export type Answer = (language: Language) => string;

/** `inCallerLanguage` for a command, whose answer the caller reads in their language too. */
export function answerInCallerLanguage<A>(languages: Languages, executes: Executes<A, Answer>): Executes<A, string> {
  return inCallerLanguage(languages, async (invoker, args: A) => {
    const answer = await executes(invoker, args);
    return answer(await languages.ofCaller(invoker.userId));
  });
}
