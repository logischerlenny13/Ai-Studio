/**
 * Security Rules Specification Verification Suite for Relais Firestore Rules.
 * Covers all 12 "Dirty Dozen" adversarial payloads defined in security_spec.md.
 */

export interface SecurityRuleTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actor: { uid: string; emailVerified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: SecurityRuleTestCase[] = [
  {
    id: 1,
    name: 'Reject unverified email profile creation',
    operation: 'create',
    path: '/users/userA',
    actor: { uid: 'userA', emailVerified: false },
    payload: { uid: 'userA', displayName: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Reject cross-user PII profile read',
    operation: 'get',
    path: '/users/userA',
    actor: { uid: 'userB', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Reject blanket list query on /users',
    operation: 'list',
    path: '/users',
    actor: { uid: 'userA', emailVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Reject shadow field injection (isAdmin: true) on profile',
    operation: 'create',
    path: '/users/userA',
    actor: { uid: 'userA', emailVerified: true },
    payload: { uid: 'userA', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Reject ownerId spoofing on chat creation',
    operation: 'create',
    path: '/users/userA/chats/chat_1',
    actor: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userB', title: 'Spoofed' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Reject ID poisoning with invalid characters or >128 chars',
    operation: 'create',
    path: '/users/userA/chats/invalid$id!123',
    actor: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', title: 'Bad ID' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Reject orphaned chat creation without parent profile doc',
    operation: 'create',
    path: '/users/userGhost/chats/chat_1',
    actor: { uid: 'userGhost', emailVerified: true },
    payload: { ownerId: 'userGhost', title: 'Orphan' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Reject client-forged createdAt timestamp',
    operation: 'create',
    path: '/users/userA/chats/chat_2',
    actor: { uid: 'userA', emailVerified: true },
    payload: { ownerId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Reject tampering with immutable uid or createdAt on profile update',
    operation: 'update',
    path: '/users/userA',
    actor: { uid: 'userA', emailVerified: true },
    payload: { uid: 'userB' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Reject oversized configuredProviders array (>15 elements)',
    operation: 'update',
    path: '/users/userA',
    actor: { uid: 'userA', emailVerified: true },
    payload: { configuredProviders: Array.from({ length: 20 }, (_, i) => `p${i}`) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Reject invalid theme enum or oversized displayName on update',
    operation: 'update',
    path: '/users/userA',
    actor: { uid: 'userA', emailVerified: true },
    payload: { theme: 'neon', displayName: 'x'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Reject message mutation or oversized message content (>20000 chars)',
    operation: 'update',
    path: '/users/userA/chats/chat_1/messages/msg_1',
    actor: { uid: 'userA', emailVerified: true },
    payload: { content: 'Tampered history' },
    expected: 'PERMISSION_DENIED',
  },
];
