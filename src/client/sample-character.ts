import type { CharacterView } from "../contract";

/** A complete character for client tests; ids follow the server's "<owner>:<uuid>" format. */
export function sampleCharacter(overrides: Partial<CharacterView> = {}): CharacterView {
  return {
    schemaVersion: 3,
    id: "7:00000000-0000-4000-8000-000000000001",
    ownerUserId: 7,
    name: "Asta",
    kin: "Human",
    profession: "Hunter",
    age: "adult",
    weakness: "Distrusts cities",
    memento: "Bone pendant",
    attributes: { STR: 12, CON: 14, AGL: 15, INT: 10, WIL: 11, CHA: 8 },
    conditions: { exhausted: false, sickly: false, dazed: true, angry: false, scared: false, disheartened: false },
    hp: { current: 9, max: 14 },
    deathRolls: { successes: 0, failures: 0 },
    wp: { current: 11, max: 11 },
    movement: 10,
    damageBonus: { STR: "none", AGL: "d4" },
    skills: [{ name: "Sneaking", attribute: "AGL", value: 14, trained: true, advancement: false }],
    abilities: [
      { name: "Night eyes", kind: "innate", wpCost: "" },
      { name: "Steady hand", kind: "heroic", wpCost: "3" },
    ],
    weapons: [{ name: "Longbow", grip: "2h", range: "100", damage: "d12", durability: 6, features: "Spare string" }],
    armor: { name: "Leather vest", rating: 1 },
    helmet: null,
    gear: [{ name: "Rope", quantity: 1 }],
    coins: { gold: 2, silver: 37, copper: 115 },
    notes: "Owes the ferryman a favour.",
    active: false,
    ...overrides,
  };
}
