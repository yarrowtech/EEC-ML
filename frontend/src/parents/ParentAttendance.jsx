import React, { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import AttendanceDashboard, { normalizeStatus } from '../components/AttendanceView';
import { parentApiJson } from './parentApi';
import useParentChildren from './useParentChildren';

const dayKey = (value) => {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Parent portal attendance — the exact same page students see
 * (total attendance ring + month calendar + day-by-day list), for the
 * child picked in the parent's child switcher.
 */
const ParentAttendance = () => {
  const navigate = useNavigate();
  const { selected: child } = useParentChildren();
  const childId = child?.id ? String(child.id) : '';

  const loader = useCallback(async () => {
    const data = await parentApiJson('/api/attendance/parent/children', {}, navigate);
    const kids = Array.isArray(data?.children) ? data.children : [];
    const entry = kids.find((k) => String(k?.student?._id) === childId) || kids[0];
    if (!entry) throw new Error('No attendance found for this child.');
    const ss = entry.sessionSummary || {};
    return {
      summary: entry.summary,
      session: ss.startDate ? { name: ss.sessionName, startDate: dayKey(ss.startDate), endDate: dayKey(ss.endDate) } : null,
      records: (Array.isArray(entry.records) ? entry.records : [])
        .filter((r) => r?.date)
        .map((r) => ({ date: String(r.date).slice(0, 10), status: normalizeStatus(r.status) })),
    };
  }, [childId, navigate]);

  // key: re-mount when the parent switches child, so the view starts fresh
  return <AttendanceDashboard key={childId || 'child'} loader={loader} />;
};

export default ParentAttendance;
