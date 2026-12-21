import type { PluginContext, TInvokerContext } from "@sharkord/plugin-sdk";
import type { GameMasterContract } from "../contract";
import { isLanguage, LANGUAGES, TextError, type Language } from "../texts";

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
    // A failed read must not replace the refusal or the answer the caller waits for.
    const { language } = await ctx.userData.get(userId).catch(() => ({ language: undefined }));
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

/**
 * The client's first write of the language it shows, for a user without a choice. Read and written here,
 * not by the client: its copy of the user's data may be stale or a failed load, which looks the same as none.
 */
export function registerLanguageAdoption(ctx: Context, languages: Languages) {
  ctx.actions.register({
    name: "language.adopt",
    description: "Stores the language the caller's client shows as their choice, unless they have one.",
    executes: inCallerLanguage(languages, async (invoker, payload: unknown) => {
      const { language } = (payload ?? {}) as { language?: unknown };
      if (!isLanguage(language)) throw new TextError("language", (t) => t.server.fields.oneOf(LANGUAGES.join(", ")));
      // ponytail: read and write are two calls, so a choice another session saves in between is lost;
      // the write comes once per page load of a user without a choice. Lock per user if that ever shows.
      const stored = await ctx.userData.get(invoker.userId);
      if (isLanguage(stored.language)) return;
      await ctx.userData.set(invoker.userId, { ...stored, language });
    }),
  });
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
