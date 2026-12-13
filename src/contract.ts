// Shared by server and client; PluginContext<C> and createCallAction<C> check
// it against TPluginContract.
export type GameMasterContract = {
  actions: {
    ping: { payload: void; response: string };
  };
};
