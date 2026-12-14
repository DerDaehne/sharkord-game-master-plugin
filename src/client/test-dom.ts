import { GlobalRegistrator } from "@happy-dom/global-registrator";

GlobalRegistrator.register();
// Tells React that tests wrap updates in act().
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
