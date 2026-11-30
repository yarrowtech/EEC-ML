const buildAchievementAcademicContext = (student, years, promotions) => {
  const activeYear = years.find((y) => y.isActive);
  const activeSession = activeYear?.name || student.academicYear || '';
  const classBySession = new Map();
  promotions.forEach((p) => {
    if (p.fromAcademicYear && p.fromClass) classBySession.set(String(p.fromAcademicYear), p.fromClass);
    if (p.toAcademicYear && p.toClass) classBySession.set(String(p.toAcademicYear), p.toClass);
  });
  if (activeSession) classBySession.set(activeSession, student.grade || classBySession.get(activeSession) || '');
  const sessionForDate = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const hit = years.find((y) => y.startDate && y.endDate && d >= new Date(y.startDate) && d <= new Date(y.endDate));
    if (hit) return hit.name;
    const startYear = d.getMonth() < 3 ? d.getFullYear() - 1 : d.getFullYear(); // Apr–Mar fallback
    return `${startYear}-${startYear + 1}`;
  };

  const achievements = (Array.isArray(student.achievements) ? student.achievements : []).map((a) => {
    const session = sessionForDate(a?.date);
    return { ...a, session, className: classBySession.get(session) || '' };
  });
  achievements.sort((a, b) => new Date(b?.date || 0) - new Date(a?.date || 0));

  return {
    achievements,
    academicContext: {
      activeSession,
      className: student.grade || '',
      history: promotions.flatMap((p) => [
        { session: p.fromAcademicYear, className: p.fromClass },
        { session: p.toAcademicYear, className: p.toClass },
      ]),
    },
  };
};

module.exports = buildAchievementAcademicContext;
