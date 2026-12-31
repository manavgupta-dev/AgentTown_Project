/** Format backend backup allocation strings for consistent, user-friendly labels. */
export function formatBackupTarget(target: string): string {
  if (target === 'none') return 'Not needed';
  if (target.toLowerCase() === 'traffic signals') return 'Traffic Signals';
  return target;
}
