import { OWNER_ROLE_ID } from "../contract";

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
