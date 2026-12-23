import { VOICE_SHEET_WIDTH } from "./voice-sheet-open";

// The host offers a plugin no place in its layout, so this is the one spot that reaches into it. All of it is
// rules, nothing is set on the host's elements: with the style element gone, the layout is the host's again.
const CHANNEL_LIST = '[data-testid="left-sidebar"]';
// A thread or the voice channel's chat.
const PANEL = '[data-testid="side-panel"]';
const OPEN_PANEL = `${PANEL}[data-open="true"]`;
const MEMBERS = "[data-open]:not([data-testid])";
// The member list is the last one. Any other bar without a known name stops all rules, so none is hidden by mistake.
const UNKNOWN_BAR = `[data-open]:not(${CHANNEL_LIST}):not(${PANEL}):not(:last-child)`;
// Known by its parts: a host built differently matches no rule, and the sheet covers it.
const ROW = `#root :has(> main):has(> ${PANEL}):has(> ${MEMBERS}):not(:has(> ${UNKNOWN_BAR}))`;
const WITH_PANEL = `${ROW}:has(> ${OPEN_PANEL})`;
// The two stand right before the member list.
const WITH_BOTH = `${ROW}:has(> ${OPEN_PANEL}:nth-last-child(3)):has(> ${OPEN_PANEL}:nth-last-child(2))`;
const SETTINGS = "#portal";

// From here on the host lays these out side by side; below, they are drawers and the sheet leaves too little beside it.
const SIDE_BY_SIDE = "(min-width: 1024px)";
// The limits keep the channel at least 512 px wide from 1280 px on, with the host's own widths:
// 288 for the channel list, 240 for the members, 384 for each panel.
const NO_ROOM_FOR_MEMBERS = `${SIDE_BY_SIDE} and (max-width: 1535.98px)`;
const NO_ROOM_FOR_ONE = `${SIDE_BY_SIDE} and (max-width: 1919.98px)`;
const NO_ROOM_FOR_BOTH = `${SIDE_BY_SIDE} and (max-width: 2303.98px)`;

/** The channel with the open panels below it, each as high as the other. */
const stacked = (row: string, rows: number) => `
  ${row} { display: grid; grid-template: repeat(${rows}, minmax(0, 1fr)) / auto minmax(0, 1fr) auto; }
  ${row} > ${CHANNEL_LIST} { grid-area: 1 / 1 / -1 / 2; }
  ${row} > main { grid-column: 2; }
  ${row} > ${PANEL} { grid-column: 2; width: auto !important; }
  ${row} > ${PANEL}[data-open="false"] { display: none; }
  ${row} > ${PANEL} > .cursor-col-resize { display: none; }
  ${row} > ${MEMBERS} { grid-area: 1 / 3 / -1 / 4; }`;

const RULES = `
@media ${SIDE_BY_SIDE} {
  ${ROW}, ${SETTINGS} { padding-right: ${VOICE_SHEET_WIDTH}px; }
}
@media ${NO_ROOM_FOR_ONE} {${stacked(WITH_PANEL, 2)}
}
@media ${NO_ROOM_FOR_BOTH} {${stacked(WITH_BOTH, 3)}
}
@media ${NO_ROOM_FOR_MEMBERS} {
  ${ROW} > ${MEMBERS} { display: none; }
}`;

/** Keeps Sharkord's channel, chats and settings clear of the voice sheet for as long as it is drawn. */
export const VoiceSheetRoom = () => <style>{RULES}</style>;
