import type { AuthUser } from '@shared/types';

/**
 * 侧栏/问候语使用的显示名：
 * 使用 EADAF 个人中心「姓名」字段（/api/v1/auth/check 的 name，即登录会话的 displayName）。
 * 注意：姓名可能与用户名相同（例如默认 admin 账号的姓名也叫 admin），这仍应原样显示姓名，而不是角色或用户名替代。
 */
export function userDisplayName(user: Pick<AuthUser, 'username' | 'displayName' | 'roleCodes'> | null | undefined): string {
  const display = String(user?.displayName || '').trim();
  if (display) return display;
  return '管理员';
}
