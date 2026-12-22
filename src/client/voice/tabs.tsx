import { useEffect, useId, useRef, useState, type ComponentType, type CSSProperties, type MouseEventHandler, type ReactNode } from "react";
import type { CharacterView } from "../../contract";
import { useTexts } from "../language";
import { TabList, tabId } from "../sheet/controls";
import { FightTab } from "./fight-tab";
import { GearTab, type GearChanges } from "./gear-tab";
import { SHEET_PADDING, type ActiveProps } from "./parts";
import { NotesTab } from "./notes-tab";
import type { SkillRollsState } from "./rolls";
import { SkillsTab } from "./skills-tab";
import { TurnAnnouncement, useOwnTurn } from "./turn-order";

/** What every tab's content gets. */
export type TabProps = Pick<ActiveProps, "busy" | "onChange"> & { character: CharacterView; rolls: SkillRollsState; gear: GearChanges; /** the id of the line that says where rolls go */ targetId: string };
export type TabEntry = { Content: ComponentType<TabProps>; /** the choice of the next roll stands above the content and its cards */ hasRolls?: boolean };

/** The tabs in their order; each one's label is `voice.tabs` in the texts. */
export const VOICE_TABS = {
  skills: { Content: SkillsTab, hasRolls: true },
  fight: { Content: FightTab, hasRolls: true },
  gear: { Content: GearTab },
  notes: { Content: NotesTab },
} satisfies Record<string, TabEntry>;

export type VoiceTab = keyof typeof VOICE_TABS;
const TAB_KEYS = Object.keys(VOICE_TABS) as VoiceTab[];

const STORAGE_KEY = "game-master:voice-tab";

// The browser refuses its storage where the user blocks it; the choice then lasts until the sheet closes.
function storedTab(): VoiceTab {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return TAB_KEYS.find((key) => key === stored) ?? "skills";
  } catch {
    return "skills";
  }
}

function storeTab(tab: VoiceTab) {
  try {
    localStorage.setItem(STORAGE_KEY, tab);
  } catch {
    // Remembering is a convenience: the tab still changes.
  }
}

/** The tab shown, remembered on this device. */
export function useVoiceTab() {
  const [tab, setTab] = useState(storedTab);
  const choose = (next: VoiceTab) => {
    setTab(next);
    storeTab(next);
  };
  return [tab, choose] as const;
}

/** Between the head and what scrolls below it, in px; the sheet's own gap is twice as wide. */
const PANEL_GAP = 8;
/** On the scrolling sheet: the head's height. */
const HEAD_HEIGHT = "--voice-head";
// Stays at the top of the scrolling sheet and reaches both of its edges.
const headStyle: CSSProperties = {
  position: "sticky",
  // A sticky part stops at the scrolling sheet's padding, where the rows below would show above it; this takes it to the edge.
  top: -SHEET_PADDING,
  zIndex: 1,
  margin: `0 -${SHEET_PADDING}px -${PANEL_GAP}px`,
  background: "var(--background)",
  borderBottom: "1px solid var(--border)",
  // The sheet is a flex column: a part that scrolls in itself would otherwise shrink to nothing once the sheet is full.
  flexShrink: 0,
};
const barStyle: CSSProperties = { padding: `4px ${SHEET_PADDING}px 8px` };
const stackStyle: CSSProperties = { display: "flex", flexDirection: "column", gap: 12 };
// Fills the sheet below the head: with less below it, a change to a short tab would pull the head down.
const belowStyle: CSSProperties = { ...stackStyle, flexShrink: 0, minHeight: `calc(100% + ${SHEET_PADDING}px - var(${HEAD_HEIGHT}, 0px))` };

// Takes what the footer leaves, for content that fills it.
const panelStyle: CSSProperties = { ...stackStyle, flexGrow: 1 };

type TabFrameProps = { tab: VoiceTab; onTab: (tab: VoiceTab) => void; /** stays above the tabs, in view with them */ head: ReactNode; children: ReactNode; footer: ReactNode; /** hears every click in the frame before its target does */ onClickCapture: MouseEventHandler };

/** The head and the row of tabs, which stay in view, over the content of the tab shown. It knows nothing of any content. */
export function TabFrame({ tab, onTab, head, children, footer, onClickCapture }: TabFrameProps) {
  const { voice: t, common } = useTexts();
  const marks: Partial<Record<VoiceTab, string>> = { fight: useOwnTurn() ? common.yourTurn : undefined };
  const panelId = useId();
  const headRef = useHeadHeightOnParent();
  const belowRef = useRef<HTMLDivElement>(null);
  // A tab scrolled far starts the next one at its top, with the tabs where they are; one scrolled less stays as it is.
  const change = (next: VoiceTab) => {
    const [headPart, below] = [headRef.current!, belowRef.current!];
    const hidden = Math.floor(headPart.getBoundingClientRect().bottom + PANEL_GAP - below.getBoundingClientRect().top);
    if (hidden > 0) headPart.parentElement!.scrollTop -= hidden;
    onTab(next);
  };
  return (
    <>
      <div ref={headRef} style={headStyle} onClickCapture={onClickCapture}>
        {head}
        <div style={barStyle}>
          <TabList tabs={TAB_KEYS.map((key) => ({ value: key, label: t.tabs[key], mark: marks[key] }))} value={tab} onChange={change} label={t.tabList} panelId={panelId} />
          <TurnAnnouncement />
        </div>
      </div>
      <div ref={belowRef} style={belowStyle} onClickCapture={onClickCapture}>
        <div id={panelId} role="tabpanel" aria-labelledby={tabId(panelId, tab)} style={panelStyle}>
          {children}
        </div>
        {footer}
      </div>
    </>
  );
}

/** Keeps the element's height on its scrolling parent: as scroll padding, so a row focused below is not scrolled under it, and for the size of what is below. */
function useHeadHeightOnParent() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = ref.current;
    const scroller = element?.parentElement;
    if (!element || !scroller) return;
    const observer = new ResizeObserver(() => {
      const height = `${element.offsetHeight}px`;
      scroller.style.scrollPaddingTop = height;
      scroller.style.setProperty(HEAD_HEIGHT, height);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      scroller.style.scrollPaddingTop = "";
      scroller.style.removeProperty(HEAD_HEIGHT);
    };
  }, []);
  return ref;
}
