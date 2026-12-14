import { GlobalRegistrator } from "@happy-dom/global-registrator";

// A client test file imports this before react-dom, which it loads with a dynamic import:
// React decides at import time whether the document supports its events.
GlobalRegistrator.register();
// Tells React that tests wrap updates in act().
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
