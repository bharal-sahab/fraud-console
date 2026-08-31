/** Human-readable account tenure for customer-facing copy. */
export function formatAccountTenure(days: number): string {
  if (days >= 365) {
    const years = Math.round(days / 365);
    return years === 1 ? '1 year' : `${years} years`;
  }
  if (days >= 30) {
    const months = Math.round(days / 30);
    return months === 1 ? '1 month' : `${months} months`;
  }
  return days === 1 ? '1 day' : `${days} days`;
}
