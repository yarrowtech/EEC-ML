import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HolidayCalendarView } from '../components/HolidayListView';
import { parentApiJson } from './parentApi';
import useParentChildren from './useParentChildren';

// Client-side cache: paint the last holiday list instantly, then refresh it
// in the background. Scoped to the logged-in token.
const HOLIDAYS_CACHE_KEY = 'parent_holidays_cache_v1';
const HOLIDAYS_CACHE_TTL_MS = 5 * 60 * 1000;

const holidaysCacheScope = () => {
  try {
    return (localStorage.getItem('token') || '').split('.')[1] || 'anonymous';
  } catch {
    return 'anonymous';
  }
};

const readHolidaysCache = () => {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(HOLIDAYS_CACHE_KEY) || 'null');
    if (!parsed || parsed.scope !== holidaysCacheScope()) return null;
    if (Date.now() - parsed.cachedAt > HOLIDAYS_CACHE_TTL_MS) return null;
    return parsed.data;
  } catch {
    return null;
  }
};

const writeHolidaysCache = (data) => {
  try {
    sessionStorage.setItem(HOLIDAYS_CACHE_KEY, JSON.stringify({ scope: holidaysCacheScope(), cachedAt: Date.now(), data }));
  } catch {
    // Storage full/blocked — caching is best-effort.
  }
};

const HolidayList = () => {
  const navigate = useNavigate();
  const { selected, loading: childrenLoading, error: childrenError } = useParentChildren();
  const [holidayData, setHolidayData] = useState(readHolidaysCache);
  const [loading, setLoading] = useState(() => !readHolidaysCache());
  const [error, setError] = useState('');
  const [examChildren, setExamChildren] = useState([]);
  const [examsLoading, setExamsLoading] = useState(true);
  const [examsError, setExamsError] = useState('');

  useEffect(() => {
    let active = true;
    const cached = readHolidaysCache();
    parentApiJson('/api/holidays/parent', {}, navigate)
      .then((data) => {
        if (!active) return;
        const next = {
          holidays: Array.isArray(data) ? data : Array.isArray(data?.holidays) ? data.holidays : [],
          schoolMeta: {
            schoolName: data?.school?.name,
            schoolAddress: data?.school?.address,
            schoolLogo: data?.school?.logo,
          },
        };
        setHolidayData(next);
        writeHolidaysCache(next);
      })
      .catch((err) => {
        if (active && !cached) setError(err.message || 'Unable to load holidays');
      })
      .finally(() => { if (active) setLoading(false); });

    parentApiJson('/api/exam/groups/parent-schedule', {}, navigate)
      .then((data) => {
        if (active) setExamChildren(Array.isArray(data?.children) ? data.children : []);
      })
      .catch(() => { if (active) setExamsError('Unable to load the exam schedule.'); })
      .finally(() => { if (active) setExamsLoading(false); });
    return () => { active = false; };
  }, [navigate]);

  const child = selected?.id && examChildren.find((entry) => String(entry.studentId) === String(selected.id));

  return (
    <HolidayCalendarView
      profile={holidayData?.schoolMeta}
      holidays={holidayData?.holidays || []}
      loading={loading}
      error={error}
      exams={child?.groups || []}
      examsLoading={examsLoading || childrenLoading}
      examsError={examsError || childrenError}
      isParent
    />
  );
};

export default HolidayList;
