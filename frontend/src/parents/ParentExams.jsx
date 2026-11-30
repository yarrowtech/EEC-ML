import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import StudentExamsView from '../components/StudentExamsView';
import { parentApiJson } from './parentApi';
import useParentChildren from './useParentChildren';

/**
 * Parent portal exam routine — the same page students see on Exams
 * (exam list with Upcoming/Ongoing/Completed tags, subject schedule with
 * building / floor / room, routine PDF), for the child picked in the
 * parent's child switcher. Student-only Practice Mock is hidden.
 */
const ParentExams = () => {
  const navigate = useNavigate();
  const { selected } = useParentChildren();
  const childId = selected?.id ? String(selected.id) : '';
  const [pdfHeader, setPdfHeader] = useState(null);

  const loadGroups = useCallback(async () => {
    const data = await parentApiJson('/api/exam/groups/parent-schedule', {}, navigate);
    const kids = Array.isArray(data?.children) ? data.children : [];
    const child = kids.find((c) => String(c.studentId) === childId) || kids[0];
    setPdfHeader({
      schoolName: String(data?.school?.name || '').trim(),
      schoolAddressLine: String(data?.school?.address || '').trim(),
      logoUrl: String(data?.school?.logo?.secure_url || data?.school?.logo || '').trim(),
      principalName: String(data?.principalName || '').trim(),
    });
    return Array.isArray(child?.groups) ? child.groups : [];
  }, [childId, navigate]);

  return (
    <StudentExamsView
      key={childId || 'child'}
      loadGroups={loadGroups}
      pdfHeaderOverride={pdfHeader}
      allowPractice={false}
    />
  );
};

export default ParentExams;
