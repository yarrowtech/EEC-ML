// Tracks which student-portal pages this student opens, so the dashboard's
// Quick Links can show *their* most-used pages. Stored per login on this device.

const KEY_PREFIX = 'student-page-usage:v1:';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // visits older than 30 days stop counting

const keyFor = () => {
  let token = '';
  try { token = localStorage.getItem('token') || ''; } catch { /* ignore */ }
  return `${KEY_PREFIX}${token.slice(-16)}`;
};

const read = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(keyFor()) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

/** Record one visit to a page (view id such as 'exams', 'chat'). */
export const recordPageVisit = (view) => {
  if (!view || view === 'dashboard' || view === 'home') return;
  try {
    const data = read();
    const entry = data[view] || { count: 0, last: 0 };
    data[view] = { count: entry.count + 1, last: Date.now() };
    localStorage.setItem(keyFor(), JSON.stringify(data));
  } catch { /* storage full / private mode — ignore */ }
};

/** Page ids ranked by recent use: frequency, with a boost for recently opened pages. */
export const getRankedPages = () => {
  const now = Date.now();
  return Object.entries(read())
    .filter(([, v]) => v && now - Number(v.last || 0) < MAX_AGE_MS)
    .map(([view, v]) => {
      const daysAgo = (now - Number(v.last || 0)) / 86400000;
      return { view, score: Number(v.count || 0) + Math.max(0, 7 - daysAgo) };
    })
    .sort((a, b) => b.score - a.score)
    .map((x) => x.view);
};
