// For tests only. Written out by hand and importing nothing: the server's and the form's tests both
// read their limits here, so a limit changed on one side alone fails that side's test.

export type TextLimit = { path: string; min: 0 | 1; max: number };

/** Every single-line text field of a character with one entry in each list, armor and a helmet. */
export const SINGLE_LINE_LIMITS: TextLimit[] = [
  { path: "name", min: 1, max: 60 },
  { path: "kin", min: 0, max: 40 },
  { path: "profession", min: 0, max: 40 },
  { path: "age", min: 0, max: 20 },
  { path: "weakness", min: 0, max: 200 },
  { path: "memento", min: 0, max: 200 },
  { path: "skills[0].name", min: 1, max: 40 },
  { path: "abilities[0].name", min: 1, max: 40 },
  { path: "abilities[0].wpCost", min: 0, max: 20 },
  { path: "weapons[0].name", min: 1, max: 40 },
  { path: "weapons[0].range", min: 0, max: 20 },
  { path: "weapons[0].damage", min: 0, max: 20 },
  { path: "weapons[0].features", min: 0, max: 200 },
  { path: "armor.name", min: 1, max: 40 },
  { path: "helmet.name", min: 1, max: 40 },
  { path: "gear[0].name", min: 1, max: 60 },
];

/** The single-line fields and the notes, the one text field that takes line breaks. */
export const TEXT_LIMITS: TextLimit[] = [...SINGLE_LINE_LIMITS, { path: "notes", min: 0, max: 4000 }];
