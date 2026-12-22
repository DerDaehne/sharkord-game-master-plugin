import { ChannelType } from "@sharkord/plugin-sdk";
import { mock } from "bun:test";
import { createContext, createElement, Fragment, useContext, useEffect, useRef, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import type { CharacterView, GameMasterContract } from "../contract";

const pushHandlers = new Set<(push: GameMasterContract["push"]) => void>();

/** Stands in for the plugin SDK in client tests; bun test shares this module, so every test file drives the same one. */
export const sdk = {
  ownUserId: 7,
  /** what `useStoreSelector` reads besides `ownUserId` */
  users: [] as { id: number; name: string }[],
  currentVoiceChannelId: undefined as number | undefined,
  /** the channel the user has open; a text channel unless a test says otherwise */
  selectedChannelId: 1 as number | undefined,
  channels: [{ id: 1, name: "General", type: ChannelType.TEXT }] as { id: number; name: string; type: ChannelType }[],
  calls: [] as string[],
  /** each call's payload, in the order of `calls` */
  payloads: [] as unknown[],
  /** hands a push to every mounted component that called usePush, as the host does */
  push: (push: GameMasterContract["push"]) => [...pushHandlers].forEach((handle) => handle(push)),
  /** settles the pending char.listMine request */
  resolveList: (_list: CharacterView[]) => {},
  /** fails the pending char.listMine request */
  rejectList: (_error: Error) => {},
  /** every page a component asked the host to open, oldest first */
  openedPages: [] as { pluginId: string; pageId: string; params?: Record<string, string> }[],
  /** answers by action name; an action without an entry succeeds with no value */
  answers: {} as Record<string, (payload: unknown) => Promise<unknown>>,
  /** what `useStoreSelector` reads as the user's hotkey setting */
  hotkeysEnabled: false,
  /** each hotkey action by id, as the most recently rendered component registered it */
  hotkeys: {} as Record<string, { label: string; handler: (phase: "down" | "up") => void }>,
  /** every notification a component asked useNotify for, oldest first */
  notifications: [] as { title: string; body?: string }[],
  /** every object a component passed to useUserData's save, oldest first */
  saves: [] as Record<string, unknown>[],
  /** answers a save; one that rejects leaves the user's data as it was */
  answerSave: (_data: Record<string, unknown>): Promise<void> => Promise.resolve(),
};

/** The host's texts of the key picker, which the plugin passes through untranslated. */
export const HOTKEY_LABELS = { unbound: "Not bound", recording: "Press a key…", clear: "Clear", hint: "Esc cancels" };

// One copy of the user's data for every component, as the host keeps it.
let userData = { data: {} as Record<string, unknown>, loading: false };
const userDataListeners = new Set<() => void>();

/** Sets what useUserData returns and re-renders every component that reads it. */
export function setUserData(data: Record<string, unknown>, loading = false) {
  userData = { data, loading };
  userDataListeners.forEach((listener) => listener());
}

/** Back to the defaults: no stored data, loaded, no saves, every save succeeds. */
export function resetUserData() {
  setUserData({});
  sdk.saves = [];
  sdk.answerSave = () => Promise.resolve();
}

function subscribeUserData(listener: () => void) {
  userDataListeners.add(listener);
  return () => userDataListeners.delete(listener);
}

// As the host does: the new data shows only once the server took it.
async function saveUserData(data: Record<string, unknown>) {
  sdk.saves.push(data);
  await sdk.answerSave(data);
  setUserData(data);
}

// The host's plugin store only exists in the running client.
export function installSdkMock() {
  mock.module("@sharkord/plugin-sdk/client", () => ({
    actions: {
      openPluginPage: (pluginId: string, pageId: string, params?: Record<string, string>) => {
        sdk.openedPages.push({ pluginId, pageId, params });
      },
    },
    createCallAction: () => (name: string, payload?: unknown) => {
      sdk.calls.push(name);
      sdk.payloads.push(payload);
      if (name === "char.listMine") {
        return new Promise((resolve, reject) => {
          sdk.resolveList = resolve;
          sdk.rejectList = reject;
        });
      }
      return sdk.answers[name]?.(payload) ?? Promise.resolve();
    },
    usePush: (handler: (push: GameMasterContract["push"]) => void) => {
      const latest = useRef(handler);
      latest.current = handler;
      useEffect(() => {
        const handle = (push: GameMasterContract["push"]) => latest.current(push);
        pushHandlers.add(handle);
        return () => void pushHandlers.delete(handle);
      }, []);
    },
    useStoreSelector: <T,>(
      select: (state: Pick<typeof sdk, "ownUserId" | "users" | "currentVoiceChannelId" | "selectedChannelId" | "channels" | "hotkeysEnabled">) => T,
    ) =>
      select(sdk),
    useHotkey: ({ id, label }: { id: string; label: string }, handler: (phase: "down" | "up") => void) => {
      sdk.hotkeys[id] = { label, handler };
    },
    useHotkeyBinding: () => ({ value: undefined, display: undefined, labels: HOTKEY_LABELS, error: undefined, onChange: () => undefined, onClear: () => {} }),
    useNotify: () => (notification: { title: string; body?: string }) => {
      sdk.notifications.push(notification);
    },
    useUserData: () => ({ ...useSyncExternalStore(subscribeUserData, () => userData), save: saveUserData }),
  }));
}

type Props = { children?: ReactNode } & Record<string, unknown>;
const passThrough = ({ children }: Props) => createElement(Fragment, null, children);
const plain =
  (tag: string, extra: object = {}) =>
  ({ variant: _variant, onEnter: _onEnter, close: _close, ...props }: Props) =>
    createElement(tag, { ...props, ...extra });

type OpenChange = (open: boolean) => void;
const DialogOpenChange = createContext<OpenChange>(() => {});
const PopoverState = createContext({ open: false, toggle: () => {} });

// As Radix's Cancel and Action do, they close the dialog after their own onClick.
const closesDialog =
  (extra: object = {}) =>
  ({ onClick, ...props }: Props) => {
    const onOpenChange = useContext(DialogOpenChange);
    const click = (event: unknown) => {
      (onClick as ((event: unknown) => void) | undefined)?.(event);
      onOpenChange(false);
    };
    return createElement("button", { ...props, ...extra, onClick: click });
  };

/** What the most recently rendered dialog and sheet were given, for props that change only Radix's behaviour. */
export const ui = {
  /** `modal` of the last rendered Sheet */
  sheetModal: undefined as unknown,
  /** `onInteractOutside` of the last rendered SheetContent */
  sheetInteractOutside: undefined as ((event: Event) => void) | undefined,
  /** `onEscapeKeyDown` of the last rendered SheetContent; Radix calls it before it closes the sheet */
  sheetEscape: undefined as ((event: Event) => void) | undefined,
  /** `close` of the last rendered SheetContent, which its X button runs */
  sheetClose: undefined as (() => void) | undefined,
  /** `style.width` of the last rendered SheetContent; happy-dom drops `min()` from an element's style */
  sheetWidth: undefined as unknown,
  /** the event the last opened SheetContent passed to onOpenAutoFocus; unless prevented, Radix focuses the first control after it */
  openAutoFocus: undefined as Event | undefined,
  /** the event the last closed dialog or sheet content passed to onCloseAutoFocus */
  closeAutoFocus: undefined as Event | undefined,
};

// Radix calls onCloseAutoFocus once the content is gone. Its fallback, the element
// focused before the dialog opened, is left out: a page must not rely on it.
function useCloseAutoFocus(onCloseAutoFocus: unknown) {
  const onClose = useRef<((event: Event) => void) | undefined>(undefined);
  onClose.current = onCloseAutoFocus as ((event: Event) => void) | undefined;
  useEffect(
    () => () => {
      ui.closeAutoFocus = new Event("close-auto-focus", { cancelable: true });
      onClose.current?.(ui.closeAutoFocus);
    },
    [],
  );
}

// Radix calls onOpenAutoFocus once the content is there. Its fallback, the first control in the content, is left out.
function useOpenAutoFocus(onOpenAutoFocus: unknown) {
  useEffect(() => {
    ui.openAutoFocus = new Event("open-auto-focus", { cancelable: true });
    (onOpenAutoFocus as ((event: Event) => void) | undefined)?.(ui.openAutoFocus);
  }, []);
}

// The content's own props, `lang` among them, stay readable on a div.
function DialogContent({ onCloseAutoFocus, ...props }: Props) {
  useCloseAutoFocus(onCloseAutoFocus);
  return createElement("div", { ...props, "data-dialog": true });
}

// Radix's own props stay off the div; a click outside and Escape are not simulated, their handlers are kept in `ui`.
function SheetContent({ onOpenAutoFocus, onCloseAutoFocus, onInteractOutside, onEscapeKeyDown, side: _side, close, ...props }: Props) {
  ui.sheetClose = close as (() => void) | undefined;
  ui.sheetWidth = (props.style as CSSProperties | undefined)?.width;
  ui.sheetInteractOutside = onInteractOutside as ((event: Event) => void) | undefined;
  ui.sheetEscape = onEscapeKeyDown as ((event: Event) => void) | undefined;
  useOpenAutoFocus(onOpenAutoFocus);
  useCloseAutoFocus(onCloseAutoFocus);
  return createElement("div", { tabIndex: -1, ...props, "data-sheet": true });
}

// The ui components need the host (they bring their own React copy), so pages
// render on plain elements in tests.
export function installUiMock() {
  mock.module("@sharkord/ui/src/components/button", () => ({
    // the variant and the size stay readable as data-variant and data-size
    Button: ({ variant, size, ...props }: Props) =>
      createElement("button", { ...props, "data-variant": variant ?? "default", "data-size": size ?? "default" }),
    // the host's colour classes of the variant
    buttonVariants: ({ variant }: { variant?: string } = {}) =>
      variant === "destructive" ? "bg-destructive text-white" : "bg-primary text-primary-foreground",
  }));
  mock.module("@sharkord/ui/src/components/input", () => ({ Input: plain("input") }));
  mock.module("@sharkord/ui/src/components/badge", () => ({ Badge: ({ variant, ...props }: Props) => createElement("span", { ...props, "data-badge": true, "data-variant": variant ?? "default" }) }));
  // The menu is always open; an item's onSelect runs on click.
  mock.module("@sharkord/ui/src/components/dropdown-menu", () => ({
    DropdownMenu: passThrough,
    DropdownMenuTrigger: passThrough,
    DropdownMenuContent: plain("div", { role: "menu" }),
    DropdownMenuItem: ({ onSelect, variant, ...props }: Props) =>
      createElement("button", { ...props, role: "menuitem", "data-variant": variant ?? "default", onClick: onSelect }),
  }));
  mock.module("@sharkord/ui/src/components/alert-dialog", () => ({
    // shown unless it is controlled and closed
    AlertDialog: ({ open, onOpenChange, children }: Props) =>
      open === false ? null : createElement(DialogOpenChange.Provider, { value: (onOpenChange as OpenChange | undefined) ?? (() => {}) }, children),
    AlertDialogTrigger: passThrough,
    AlertDialogContent: DialogContent,
    AlertDialogHeader: passThrough,
    AlertDialogFooter: passThrough,
    AlertDialogTitle: passThrough,
    AlertDialogDescription: passThrough,
    AlertDialogCancel: closesDialog(),
    AlertDialogAction: closesDialog({ "data-confirm": true }),
  }));
  mock.module("@sharkord/ui/src/components/sheet", () => ({
    Sheet: ({ open, modal, children }: Props) => {
      ui.sheetModal = modal;
      return open ? createElement(Fragment, null, children) : null;
    },
    SheetContent,
    SheetHeader: plain("div"),
    SheetTitle: plain("h2"),
    SheetDescription: plain("p"),
  }));
  // Controlled as Radix's is: a click on the trigger asks onOpenChange for the other state,
  // and the content is there only while open.
  mock.module("@sharkord/ui/src/components/popover", () => ({
    Popover: ({ open, onOpenChange, children }: Props) =>
      createElement(PopoverState.Provider, { value: { open: open === true, toggle: () => (onOpenChange as OpenChange | undefined)?.(open !== true) } }, children),
    PopoverTrigger: ({ children }: Props) => createElement("span", { onClick: useContext(PopoverState).toggle }, children),
    PopoverContent: ({ align: _align, ...props }: Props) => (useContext(PopoverState).open ? createElement("div", { ...props, "data-popover": true }) : null),
  }));
  // The key picker as its button, which shows the bound key or the unbound text.
  mock.module("@sharkord/ui/src/components/hotkey-input", () => ({
    HotkeyInput: ({ labels }: Props) => createElement("button", { type: "button", "data-hotkey-input": true }, (labels as typeof HOTKEY_LABELS).unbound),
  }));
}
