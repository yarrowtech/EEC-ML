import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AchievementGallery } from '../components/AchievementsView';
import { useSharedChildSelection } from './ChildSwitcher';
import { parentApiFetch, parentApiJson } from './parentApi';

/* ---------- client cache (stale-while-revalidate, per login) ----------
 * Show cached achievements while refreshing on each visit. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const cacheKey = () => {
  let t = '';
  try { t = localStorage.getItem('token') || ''; } catch { /* ignore */ }
  return `parent:achievements:v4:${t.slice(-16)}`;
};
let memCache = null;
const inflight = new Map();
const readCache = () => {
  const key = cacheKey();
  if (memCache?.key === key) return memCache;
  try {
    const entry = JSON.parse(localStorage.getItem(key) || 'null');
    memCache = entry && Date.now() - entry.at < MAX_AGE_MS ? { ...entry, key } : null;
  } catch { memCache = null; }
  return memCache;
};
const writeCache = (data) => {
  memCache = { key: cacheKey(), at: Date.now(), data };
  try { localStorage.setItem(memCache.key, JSON.stringify({ at: memCache.at, data })); } catch { /* quota */ }
};

const AchievementsView = () => {
  const navigate = useNavigate();
  const initial = readCache()?.data;
  const [childrenReports, setChildrenReports] = useState(initial?.children || []);
  const [school, setSchool] = useState(initial?.school || {});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const key = cacheKey();
      if (!inflight.has(key)) {
        const request = parentApiJson('/api/parent/auth/achievements', {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache' },
        }, navigate)
          .finally(() => inflight.delete(key));
        inflight.set(key, request);
      }
      const data = await inflight.get(key);
      if (key !== cacheKey()) return;
      const children = (Array.isArray(data?.children) ? data.children : []).map((c) => ({
        ...c,
        achievements: Array.isArray(c.achievements) ? c.achievements : [],
      }));
      setChildrenReports(children);
      setSchool(data?.school || {});
      writeCache({ children, school: data?.school || {} });
    } catch (err) {
      setError(err.message || 'Unable to load achievements');
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => { load(); }, [load]);

  const childOptions = useMemo(
    () => childrenReports.map((c) => ({ id: String(c.studentId || ''), name: c.studentName || 'Student' })),
    [childrenReports],
  );
  const [, , selectedOption] = useSharedChildSelection(childOptions);
  const child = childrenReports.find((c) => String(c.studentId) === selectedOption?.id);
  const hasAchievements = Boolean(child?.achievements?.length);
  const fetchUploadedCertificate = (achievement) => {
    const achievementId = achievement._id || achievement.id;
    if (!child?.studentId || !achievementId) return fetch(achievement.certificateUrl);
    return parentApiFetch(
      `/api/parent/auth/achievements/${encodeURIComponent(child.studentId)}/${encodeURIComponent(achievementId)}/certificate`,
      {},
      navigate,
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <AchievementGallery
        key={child?.studentId}
        achievements={child?.achievements || []}
        academicContext={child?.academicContext}
        student={{ name: child?.studentName, grade: child?.grade }}
        profile={{ schoolName: school.name, schoolLogo: school.logo, principalName: school.principalName }}
        classTeacherName={child?.classTeacher}
        loading={(loading && !hasAchievements) || (childrenReports.length > 0 && !child)}
        error={hasAchievements ? '' : error}
        onRetry={load}
        fetchUploadedCertificate={fetchUploadedCertificate}
        isParent
      />
    </div>
  );
};

export default AchievementsView;
