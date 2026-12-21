import type { TPluginPermissionDefinition } from "@sharkord/plugin-sdk";
import { OWNER_ROLE_ID } from "../contract";

/** An admin's stored role settings refer to these keys, so they never change, whatever the commands are called. */
export const ROLL_PERMISSION = "roll";
export const COMBAT_PERMISSION = "combat";

/** Everyone by default, so an update locks no player out; an admin restricts them per role. */
export const PLUGIN_PERMISSIONS: TPluginPermissionDefinition[] = [
  {
    key: ROLL_PERMISSION,
    name: "Roll dice",
    description: "Use /db-roll and /db-check, and roll from the character sheet.",
    defaultAccess: "everyone",
  },
  {
    key: COMBAT_PERMISSION,
    name: "Run combat",
    description: "Use /db-combat. The game master role is needed as well.",
    defaultAccess: "everyone",
  },
];

/** `gmRoleId` 0 means the setting is unset: then only the server owner is game master. */
export function isGm(roleIds: readonly number[], gmRoleId: number): boolean {
  return roleIds.includes(OWNER_ROLE_ID) || (gmRoleId !== 0 && roleIds.includes(gmRoleId));
}

export function gmUserIds(users: readonly { id: number; roleIds: readonly number[] }[], gmRoleId: number): number[] {
  return users.filter((user) => isGm(user.roleIds, gmRoleId)).map((user) => user.id);
}

export function canAccessCharacter(ownerUserId: number, callerUserId: number, callerIsGm: boolean): boolean {
  return callerIsGm || ownerUserId === callerUserId;
}
