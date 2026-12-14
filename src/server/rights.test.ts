import { expect, test } from "bun:test";
import { OWNER_ROLE_ID } from "../contract";
import { canAccessCharacter, gmUserIds, isGm } from "./rights";

const GM_ROLE = 5;
const PLAYER_ROLE = 2;

test("the server owner is game master whether or not gmRole is set", () => {
  expect(isGm([OWNER_ROLE_ID], 0)).toBe(true);
  expect(isGm([OWNER_ROLE_ID], GM_ROLE)).toBe(true);
});

test("a holder of the gmRole is game master", () => {
  expect(isGm([PLAYER_ROLE, GM_ROLE], GM_ROLE)).toBe(true);
});

test("without the gmRole a user is no game master", () => {
  expect(isGm([PLAYER_ROLE], GM_ROLE)).toBe(false);
  expect(isGm([], GM_ROLE)).toBe(false);
});

test("an unset gmRole (0) makes nobody but the owner game master, not even a role with id 0", () => {
  expect(isGm([PLAYER_ROLE], 0)).toBe(false);
  expect(isGm([0], 0)).toBe(false);
});

test("gmUserIds lists exactly the owner and the gmRole holders", () => {
  const users = [
    { id: 1, roleIds: [OWNER_ROLE_ID] },
    { id: 7, roleIds: [PLAYER_ROLE] },
    { id: 8, roleIds: [PLAYER_ROLE, GM_ROLE] },
  ];

  expect(gmUserIds(users, GM_ROLE)).toEqual([1, 8]);
  expect(gmUserIds(users, 0)).toEqual([1]);
});

test("a character is reachable for its owner and for a game master only", () => {
  expect(canAccessCharacter(7, 7, false)).toBe(true);
  expect(canAccessCharacter(7, 8, true)).toBe(true);
  expect(canAccessCharacter(7, 8, false)).toBe(false);
});
