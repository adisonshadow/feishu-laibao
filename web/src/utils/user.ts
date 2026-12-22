import type { AuthUser } from '@shared/types';

/**
 * 侧栏/问候语使用的显示名：
 * - 优先 EADAF 的 name（displayName）；
 * - 当 EADAF 的 name 与 username 相同（如默认 admin 账号）或为空时，不展示用户名，回退为角色称呼；
 * - 普通用户（name 与 username 不同）仍显示真实姓名。
 */
export function userDisplayName(user: Pick<AuthUser, 'username' | 'displayName' | 'roleCodes'> | null | undefined): string {
  const display = String(user?.displayName || '').trim();
  const username = String(user?.username || '').trim();
  if (display && display.toLowerCase() !== username.toLowerCase()) return display;
  const roles = user?.roleCodes || [];
  if (roles.includes('SUPER_ADMIN')) return '超级管理员';
  return '管理员';
}
