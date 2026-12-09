// Public, fixed messages only. Never surface arbitrary database or provider errors.
export const deletionConflictMessages = {
  DBK189_REGISTRATION_PENDING: 'Finish product registration or variant allocation before deleting.',
  DBK189_REVISION_CHANGED: 'Product changed. Reopen the confirmation to review the latest stock.',
  DBK189_RESERVED_STOCK: 'This product has reserved stock. Resolve the outstanding order before deleting.',
  DBK189_LEGACY_ORDER: 'This item belongs to an outstanding order. Finish or cancel it before deletion.',
  DBK189_OUTSTANDING_ORDER: 'An outstanding payment or fulfilment uses this item. Resolve it before deleting.',
  DBK189_STOCK_CHANGED: 'Stock changed since confirmation. Reopen Delete and review the new quantities.',
  DBK189_SYNC_PENDING: 'Stock removal is recorded. Retry Delete to finish catalogue synchronization; stock will not be removed twice.',
} as const;

export function catalogueDeletionFeedback(path: string, status: number, code: unknown): string | undefined {
  if (!/^\/api\/backoffice\/products\/[^/]+\/delete$/.test(path)) return;
  if (typeof code !== 'string' || !Object.prototype.hasOwnProperty.call(deletionConflictMessages, code)) return;
  if (status !== (code === 'DBK189_SYNC_PENDING' ? 503 : 409)) return;
  return deletionConflictMessages[code as keyof typeof deletionConflictMessages];
}
