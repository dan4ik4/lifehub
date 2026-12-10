export function financeCoverageKey(account: string, month: string, currency: string, today: string) {
  return `lifehub.finance-coverage.${account}.${month}.${currency}.${today}`;
}

export function readFinanceCoverage(key: string, month: string, today: string) {
  try {
    const start = sessionStorage.getItem(key) ?? '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(start) && start.slice(0, 7) === month && start < today) return start;
  } catch { /* The forecast can still be calculated with the in-page controls. */ }
  return null;
}

export function writeFinanceCoverage(key: string, start: string | null) {
  try {
    if (start) sessionStorage.setItem(key, start);
    else sessionStorage.removeItem(key);
  } catch { /* The forecast can still be calculated with the in-page controls. */ }
}
