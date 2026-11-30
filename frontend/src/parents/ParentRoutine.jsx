import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import RoutineView from '../components/RoutineView';
import { parentApiJson } from './parentApi';
import useParentChildren from './useParentChildren';

/**
 * Parent portal class routine — the same page students see (day tabs,
 * weekly grid, class details, PDF download), for the child picked in the
 * parent's child switcher.
 */
const ParentRoutine = () => {
  const navigate = useNavigate();
  const { selected } = useParentChildren();
  const childId = selected?.id ? String(selected.id) : '';
  const [meta, setMeta] = useState(null); // class/section/school for the header + PDF

  const loadSchedule = useCallback(async () => {
    const data = await parentApiJson('/api/parent/auth/routine', {}, navigate);
    const list = Array.isArray(data?.children) ? data.children : [];
    const child = list.find((c) => String(c.studentId) === childId) || list[0];
    if (!child) throw new Error('No routine found for this child.');
    const school = data?.school || {};
    setMeta({
      name: child.studentName || child.name || '',
      className: child.className || child.grade || '',
      sectionName: child.sectionName || child.section || '',
      schoolName: school.name || '',
      schoolAddress: school.address || '',
      schoolLogo: school.logo?.secure_url || school.logo || '',
    });
    return child.schedule || {};
  }, [childId, navigate]);

  useEffect(() => { setMeta(null); }, [childId]);

  return (
    <RoutineView
      key={childId || 'child'}
      loadSchedule={loadSchedule}
      profileOverride={meta || {}}
      cacheKey={`parentRoutineCacheV1:${childId}`}
    />
  );
};

export default ParentRoutine;
