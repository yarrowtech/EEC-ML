import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { LineChart, Line, XAxis, YAxis, Tooltip as ReTooltip, Legend, ResponsiveContainer, CartesianGrid } from 'recharts';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import {
  BookOpen, ClipboardList, CalendarDays, Compass, CalendarCheck, FileText,
  Bell, MessageSquare, ChevronLeft, ChevronRight, Pause, Play, Clock, MapPin,
  GraduationCap, Brain, Target, BarChart3, FileBadge, Video, Trophy, Star,
} from 'lucide-react';
import { getRankedPages } from '../utils/studentPageUsage';
import { getStudentModuleNotificationCount } from '../utils/moduleNotificationUtils';
import QuickStats from './QuickStats';
import EmptyState from './EmptyState';
import { Skeleton } from './ui/skeleton';
import { fetchCachedJson, peekCachedJson } from '../utils/studentApiCache';
import { STUDENT_API_BASE, STUDENT_DASHBOARD_TTL_MS } from '../utils/studentDashboardPrefetch';
import { useStudentDashboard } from './StudentDashboardContext';
import FileTypeIcon, { fileKindOf } from './FileTypeIcon';

const API_BASE = STUDENT_API_BASE;

/** Small inline "this widget failed to load" card with a retry affordance, so a
 *  backend error on a dashboard analytics endpoint is visible instead of the
 *  card silently disappearing. */
const CardError = ({ onRetry, label }) => (
  <div className="rounded-2xl border border-amber-100 bg-white p-4 shadow-sm">
    <p className="text-sm font-bold text-[#0f172a]">{label}</p>
    <p className="mt-1 text-xs text-[#64748b]">Couldn&apos;t load this right now.</p>
    <button
      type="button"
      onClick={onRetry}
      className="mt-2 rounded-lg bg-amber-100 px-3 py-1 text-xs font-bold text-amber-800 hover:bg-amber-200"
    >
      Retry
    </button>
  </div>
);

/** Fetch-with-state hook for the dashboard cards: tracks loading + error and
 *  exposes a reload() the CardError button calls. */
const useCardData = (url, pick) => {
  // Seed from the last cached payload (even if stale) so cards paint instantly;
  // the effect below then revalidates in the background.
  const [state, setState] = useState(() => {
    const cached = peekCachedJson(url);
    return cached
      ? { data: pick(cached), loading: false, error: false }
      : { data: null, loading: true, error: false };
  });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => (s.data != null ? { ...s, error: false } : { ...s, loading: true, error: false }));
    fetchCachedJson(url, { ttlMs: STUDENT_DASHBOARD_TTL_MS, forceRefresh: nonce > 0 })
      .then((r) => { if (alive) setState({ data: pick(r), loading: false, error: false }); })
      .catch((err) => {
        if (!alive) return;
        // An auth failure is already being handled globally — don't also show a retry card.
        if (err?.code === 'expired') return;
        // Keep showing last-known data on a transient failure.
        setState((s) => (s.data != null ? { ...s, loading: false } : { data: null, loading: false, error: true }));
      });
    return () => { alive = false; };
  }, [url, nonce]); // `pick` is a stable inline mapper per card — intentionally not a dep
  return { ...state, reload: () => setNonce((n) => n + 1) };
};

// ── Hero card ────────────────────────────────────────────────────────────
const QUOTES = [
  { text: 'Learning never exhausts the mind. Every new thing makes you stronger!' },
  { text: 'Small steps every day add up to big results over time.' },
  { text: 'Curiosity is the engine of achievement. Keep asking why.' },
  { text: 'Mistakes are proof that you are trying. Keep going!' },
  { text: 'The expert in anything was once a beginner.' },
  { text: 'Knowledge is a treasure that follows its owner everywhere.' },
  { text: 'Focus on progress, not perfection.' },
  { text: "Don't watch the clock; do what it does — keep going!" },
  { text: "Believe in yourself. You're capable of amazing things!" },
  { text: 'Champions are made from desire, dream, and vision!' },
];

/** Campus "hero" illustration — a flat SVG stand-in for a real campus photo so
 *  the hero card never depends on an uploaded asset being present. */
const CampusIllustration = () => (
  <svg viewBox="0 0 400 300" className="h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect width="400" height="300" fill="#eef2ff" />
    <circle cx="300" cy="70" r="90" fill="#e0e7ff" />
    <rect x="60" y="150" width="280" height="110" rx="4" fill="#ffffff" stroke="#c7d2fe" strokeWidth="2" />
    <rect x="60" y="120" width="280" height="34" fill="#a5b4fc" />
    <polygon points="50,150 200,100 350,150" fill="#818cf8" />
    {Array.from({ length: 6 }).map((_, col) => (
      <rect key={col} x={90 + col * 40} y={175} width="18" height="24" rx="2" fill="#c7d2fe" />
    ))}
    {Array.from({ length: 6 }).map((_, col) => (
      <rect key={`b-${col}`} x={90 + col * 40} y={210} width="18" height="24" rx="2" fill="#c7d2fe" />
    ))}
    <rect x="186" y="210" width="28" height="48" rx="2" fill="#6366f1" />
    <rect x="0" y="258" width="400" height="42" fill="#d9f99d" opacity="0.5" />
    <circle cx="340" cy="235" r="22" fill="#86efac" opacity="0.7" />
    <circle cx="40" cy="245" r="16" fill="#86efac" opacity="0.7" />
  </svg>
);

const HeroCard = () => {
  const { profile, classTeacher, loading } = useStudentDashboard();

  const studentData = profile || {
    name: 'Student', username: '', grade: '', section: '',
    className: '', sectionName: '', rollNumber: '', roll: '',
    campusName: '', campusType: '', profilePic: null,
  };

  const displayClass = studentData.className || studentData.grade || '';
  const displaySection = studentData.sectionName || studentData.section || '';
  const displayRoll = studentData.rollNumber || studentData.roll || '';
  const displayCampus = studentData.campusName
    ? (studentData.campusType ? `${studentData.campusName} (${studentData.campusType})` : studentData.campusName)
    : '';

  const profileImage = studentData.profilePic || studentData.avatar || '';
  const hasProfileImage = typeof profileImage === 'string' && profileImage.trim() !== '';
  const nameParts = (studentData.name || '').trim().split(/\s+/).filter(Boolean);
  const initials = (nameParts.length >= 2
    ? `${nameParts[0][0]}${nameParts[nameParts.length - 1][0]}`
    : (nameParts[0]?.[0] || 'S')).toUpperCase();

  const tags = [
    displayClass ? `Class ${displayClass}${displaySection ? ` - ${displaySection}` : ''}` : (displaySection || null),
    displayRoll ? `Roll ${displayRoll}` : null,
    displayCampus || null,
    classTeacher?.name ? `Class Teacher: ${classTeacher.name}` : null,
  ].filter(Boolean);

  if (loading) {
    return <Skeleton className="h-[280px] w-full rounded-2xl" />;
  }

  // With a cover photo the card goes dark so the details blend into the photo.
  const hasCover = Boolean(profile?.schoolCoverImage);

  return (
    <Motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className={`relative flex h-full w-full flex-col overflow-hidden rounded-2xl ${hasCover ? 'bg-slate-800' : 'bg-white'} shadow-[0px_4px_20px_rgba(0,0,0,0.03),0px_1px_3px_rgba(0,0,0,0.05)]`}
    >
      {hasCover && (
        // Left side: the same photo, blurred (frosted) instead of solid black,
        // so the student details sit on a soft backdrop.
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden overflow-hidden sm:block">
          <div className="absolute inset-0 scale-110 bg-cover bg-center blur-2xl" style={{ backgroundImage: `url(${profile.schoolCoverImage})` }} />
          <div className="absolute inset-0 bg-slate-900/35" />
        </div>
      )}
      {hasCover && (
        // Photo fully clear on the right, fading on its left edge into the
        // blurred backdrop behind the student details.
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 hidden w-[75%] overflow-hidden sm:block"
          style={{
            maskImage: 'linear-gradient(to right, transparent 0%, black 18%)',
            WebkitMaskImage: 'linear-gradient(to right, transparent 0%, black 18%)',
          }}
        >
          <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${profile.schoolCoverImage})` }} />
          <div className="absolute inset-0 bg-linear-to-r from-slate-900/30 from-0% via-transparent via-35% to-transparent" />
        </div>
      )}
      {hasCover && (
        // Mobile: the cover photo fills the whole card; only the content block
        // below gets a dark backing.
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-cover bg-center sm:hidden"
          style={{ backgroundImage: `url(${profile.schoolCoverImage})` }}
        >
          {/* Black shade rising from the bottom edge, fading out toward the top */}
          <div className="absolute inset-0 bg-linear-to-t from-black/85 via-black/40 to-transparent" />
        </div>
      )}
      <div className="relative z-10 grid flex-1 grid-cols-1 sm:grid-cols-2">
        {/* Left: profile info — centred on mobile, left-aligned from sm up */}
        <div
          className={`flex flex-col items-center gap-3 p-6 text-center sm:items-start sm:text-left md:max-lg:gap-2 md:max-lg:p-4 lg:gap-2 lg:p-4 ${
            hasCover ? 'max-sm:m-3 max-sm:rounded-2xl max-sm:bg-slate-900/30 max-sm:p-5 max-sm:backdrop-blur-md max-sm:ring-1 max-sm:ring-white/20' : ''
          }`}
        >
          <div className="relative w-fit">
            {hasProfileImage ? (
              <img
                src={profileImage}
                alt=""
                className="h-20 w-20 rounded-full border-[3px] border-gray-100 object-cover md:max-lg:h-14 md:max-lg:w-14 lg:h-16 lg:w-16"
                onError={(e) => { e.target.style.display = 'none'; }}
              />
            ) : (
              <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-gray-100 bg-[#eef2ff] md:max-lg:h-14 md:max-lg:w-14 lg:h-16 lg:w-16">
                <span className="select-none text-2xl font-bold text-[#4f46e5] md:max-lg:text-lg lg:text-xl">{initials}</span>
              </div>
            )}
            <span className="absolute bottom-1 right-1 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-400 md:max-lg:bottom-0 md:max-lg:right-0 md:max-lg:h-3 md:max-lg:w-3" />
          </div>

          <div>
            <h1 className={`text-2xl font-bold leading-tight tracking-tight md:max-lg:text-lg lg:text-xl ${hasCover ? 'text-white' : 'text-[#0f172a]'}`}>
              {studentData.name || 'Student'}
            </h1>
            {studentData.username && (
              <p className={`mt-0.5 text-xs ${hasCover ? 'text-white/70' : 'text-[#9ca3af]'}`}>ID: {studentData.username}</p>
            )}
            {studentData.academicYear && (
              <p className={`mt-0.5 text-xs font-medium ${hasCover ? 'text-white/80' : 'text-[#64748b]'}`}>
                Academic Year {studentData.academicYear}
              </p>
            )}
          </div>

          {tags.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 pt-1 sm:justify-start">
              {tags.map((tag, index) => (
                <span key={tag} className={`inline-flex items-center gap-1.5 text-xs font-medium ${hasCover ? 'text-white/90' : 'text-[#4338ca]'}`}>
                  {/* No dot before the first tag (the class) */}
                  {index > 0 && <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${hasCover ? 'bg-white/80' : 'bg-[#6366f1]'}`} />}
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Right: campus illustration (only when the school has no cover photo) */}
        {!hasCover && (
          <div className="relative hidden min-h-[220px] sm:block md:max-lg:min-h-[140px] lg:min-h-[160px]">
            <CampusIllustration />
            <div className="pointer-events-none absolute inset-0 bg-linear-to-l from-transparent via-white/0 to-white/60" />
          </div>
        )}
      </div>
      {/* Daily Boost sits inside the card; over the photo a soft bottom shade keeps the white text readable. */}
      <div className={`relative z-10 px-6 pb-4 pt-2 md:max-lg:px-4 md:max-lg:pb-3 md:max-lg:pt-0 lg:px-4 lg:pb-3 lg:pt-0 ${hasCover ? 'bg-linear-to-t from-black/70 to-transparent' : ''}`}>
        <DailyBoost dark={hasCover} />
      </div>
    </Motion.div>
  );
};

// ── Daily boost quote carousel ──────────────────────────────────────────
/** Rotating quote strip. Rendered inside the hero card (no own background);
 *  `dark` switches to light text for the black cover-photo card. */
const DailyBoost = ({ dark = false }) => {
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [direction, setDirection] = useState(1);

  const go = useCallback((step) => {
    setDirection(step);
    setCurrent((p) => (p + step + QUOTES.length) % QUOTES.length);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => go(1), 5000);
    return () => clearInterval(id);
  }, [playing, go]);

  const quoteVariants = {
    enter: (dir) => ({ opacity: 0, x: dir > 0 ? 24 : -24 }),
    center: { opacity: 1, x: 0 },
    exit: (dir) => ({ opacity: 0, x: dir > 0 ? -24 : 24 }),
  };

  return (
    <div className="flex flex-col items-center gap-2 sm:flex-row sm:flex-wrap sm:gap-3">
      <div className="hidden shrink-0 items-center gap-2.5 sm:flex">
        <span className={`hidden h-7 w-7 items-center justify-center rounded-lg sm:flex ${dark ? 'bg-white/15' : 'bg-[#eef2ff] text-[#4f46e5]'}`}>⚡</span>
        {/* <span className={`text-xs font-bold uppercase tracking-wide ${dark ? 'text-white/70' : 'text-[#6b7280]'}`}>Daily Boost</span> */}
      </div>

      {/* Every quote is laid out invisibly in the same grid cell, so the box is
          always as tall as the longest quote and never jumps between slides. */}
      <div className="relative grid w-full min-w-0 overflow-hidden sm:w-auto sm:flex-1">
        {QUOTES.map((quote) => (
          <p
            key={quote.text}
            aria-hidden="true"
            className="invisible col-start-1 row-start-1 text-center text-sm leading-snug sm:text-left"
          >
            {quote.text}
          </p>
        ))}
        <AnimatePresence custom={direction} mode="wait">
          <Motion.p
            key={current}
            custom={direction}
            variants={quoteVariants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: 0.22, ease: 'easeInOut' }}
            className={`col-start-1 row-start-1 self-center text-center text-sm leading-snug sm:text-left ${dark ? 'text-white' : 'text-[#374151]'}`}
          >
            {QUOTES[current].text}
          </Motion.p>
        </AnimatePresence>
      </div>

      <div className="flex shrink-0 items-center justify-center gap-1.5">
        <button type="button" onClick={() => go(-1)} aria-label="Previous" className={`flex h-7 w-7 items-center justify-center rounded-full border ${dark ? 'border-white/30 text-white hover:bg-white/10' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
          <ChevronLeft size={15} />
        </button>
        <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'} className={`flex h-7 w-7 items-center justify-center rounded-full border ${dark ? 'border-white/30 text-white hover:bg-white/10' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <button type="button" onClick={() => go(1)} aria-label="Next" className={`flex h-7 w-7 items-center justify-center rounded-full border ${dark ? 'border-white/30 text-white hover:bg-white/10' : 'border-gray-200 text-gray-500 hover:bg-gray-50'}`}>
          <ChevronRight size={15} />
        </button>
      </div>
    </div>
  );
};

// ── Today's schedule ─────────────────────────────────────────────────────
const dayOrder = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

const normalizeValue = (value) => String(value ?? '').trim().toLowerCase();

const isBreakSession = (session) =>
  normalizeValue(session?.subject || session?.course || session?.title) === 'break';

const SCHEDULE_PREVIEW_COUNT = 3;

// "HH:MM" / "H:MM AM" → minutes since midnight (null if unparseable).
const toMinutes = (value) => {
  const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const meridiem = match[3]?.toLowerCase();
  if (meridiem === 'pm' && hours < 12) hours += 12;
  if (meridiem === 'am' && hours === 12) hours = 0;
  return hours * 60 + Number(match[2]);
};

// minutes since midnight → "10:00 am"
const formatClock = (minutes) => {
  if (minutes === null) return '';
  const h24 = Math.floor(minutes / 60) % 24;
  const mm = String(minutes % 60).padStart(2, '0');
  const h12 = h24 % 12 || 12;
  return `${h12}:${mm} ${h24 < 12 ? 'am' : 'pm'}`;
};

const sessionStartMinutes = (session) =>
  toMinutes(session.startTime || (session.time ? session.time.split('-')[0] : ''));

const sessionEndMinutes = (session) =>
  toMinutes(session.endTime || (session.time ? session.time.split('-')[1] : ''));

const TodaySchedule = ({ setActiveView }) => {
  const { profile } = useStudentDashboard();
  const { data: rawSchedule, loading, error, reload } = useCardData(
    `${API_BASE}/api/student/auth/schedule`,
    (r) => r?.data?.schedule || r?.data?.routine || r?.schedule || {}
  );

  const todaySessions = useMemo(() => {
    if (!rawSchedule) return [];
    const todayKey = dayOrder[new Date().getDay()];
    const entries = Array.isArray(rawSchedule)
      ? rawSchedule.filter((s) => normalizeValue(s.day || s.weekday || s.dayOfWeek) === todayKey)
      : (rawSchedule[todayKey] || rawSchedule[todayKey?.charAt(0).toUpperCase() + todayKey?.slice(1)] || []);

    const classValues = [profile?.className, profile?.grade].filter(Boolean).map(normalizeValue);
    const sectionValues = [profile?.sectionName, profile?.section].filter(Boolean).map(normalizeValue);

    const filtered = (Array.isArray(entries) ? entries : []).filter((entry) => {
      const entryClass = normalizeValue(entry.className || entry.class || entry.grade || entry.standard);
      const entrySection = normalizeValue(entry.sectionName || entry.section || entry.division);
      const classOk = !entryClass || classValues.length === 0 || classValues.includes(entryClass);
      const sectionOk = !entrySection || sectionValues.length === 0 || sectionValues.includes(entrySection);
      return classOk && sectionOk;
    });

    return filtered
      .slice()
      .sort((a, b) => (Number(a.period) || 999) - (Number(b.period) || 999));
  }, [rawSchedule, profile]);

  // Show the first few periods; "More" reveals the rest inside a scrollable list.
  const [expanded, setExpanded] = useState(false);
  const listRef = useRef(null);
  const hiddenCount = Math.max(0, todaySessions.length - SCHEDULE_PREVIEW_COUNT);
  const visibleSessions = expanded ? todaySessions : todaySessions.slice(0, SCHEDULE_PREVIEW_COUNT);
  // Height of the collapsed list. When expanded the list is capped to it and
  // scrolls, so the card (and the cards beside it in the row) never grow.
  const [collapsedHeight, setCollapsedHeight] = useState(null);

  // Current time in minutes, refreshed every minute so periods flip to
  // "Completed" while the dashboard stays open.
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });
  useEffect(() => {
    const id = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60 * 1000);
    return () => clearInterval(id);
  }, []);

  const toggleExpanded = () => {
    if (!expanded && listRef.current) setCollapsedHeight(listRef.current.offsetHeight);
    setExpanded((v) => !v);
  };

  useEffect(() => {
    if (!expanded || !listRef.current) return;
    const nextItem = listRef.current.children[SCHEDULE_PREVIEW_COUNT];
    if (nextItem) listRef.current.scrollTo({ top: nextItem.offsetTop, behavior: 'smooth' });
  }, [expanded]);

  return (
    <div className="flex h-full flex-col rounded-2xl bg-white p-4 shadow-sm">
      <div className="-mx-4 -mt-4 mb-3 flex items-center gap-2 rounded-t-2xl border-b border-gray-100 bg-gray-100 px-4 py-3">
        <CalendarDays size={16} className="text-[#4f46e5]" aria-hidden="true" />
        <h2 className="text-sm font-bold text-[#0f172a]">Today&apos;s Schedule</h2>
      </div>

      {error && <CardError label="Today's Schedule" onRetry={reload} />}

      {!error && loading && (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}
        </div>
      )}

      {!error && !loading && todaySessions.length === 0 && (
        <p className="py-6 text-center text-sm text-gray-400">No classes scheduled for today.</p>
      )}

      {!error && !loading && todaySessions.length > 0 && (
        <ol
          ref={listRef}
          className={`relative space-y-2.5 border-l-2 border-dashed border-gray-300 pl-5 ${expanded ? 'overflow-y-auto pr-1' : ''}`}
          style={expanded && collapsedHeight ? { maxHeight: collapsedHeight } : undefined}
        >
          {visibleSessions.map((session, i) => {
            const subject = session.subject?.name || session.subject || session.course || session.title || 'Class';
            const startLabel = formatClock(sessionStartMinutes(session));
            const endLabel = formatClock(sessionEndMinutes(session));
            const timeLabel = startLabel && endLabel
              ? `${startLabel} - ${endLabel}`
              : (startLabel || endLabel || session.time || '');
            const teacherName = isBreakSession(session) ? '' : String(session.instructor || session.teacher?.name || session.teacherName || '').trim();
            const showTeacher = teacherName && !['-', 'tba'].includes(teacherName.toLowerCase());
            const isBreak = isBreakSession(session);
            const endMinutes = sessionEndMinutes(session);
            const startMinutes = sessionStartMinutes(session);
            const isCompleted = endMinutes !== null && nowMinutes >= endMinutes;
            // The period running right now gets a highlighted row and a NOW badge.
            const isNow = startMinutes !== null && endMinutes !== null && nowMinutes >= startMinutes && nowMinutes < endMinutes;
            const location = isBreak ? '' : [
              session.building,
              session.floor,
              session.room ? `Room ${session.room}` : '',
            ].filter(Boolean).join(' · ');
            return (
              <li key={`${subject}-${i}`} className={`relative ${isNow ? '-ml-2 rounded-xl bg-[#eef2ff] py-1.5 pl-2 pr-1.5 ring-1 ring-[#c7d2fe]' : ''}`} aria-current={isNow ? 'time' : undefined}>
                <span className={`absolute top-1 h-2.5 w-2.5 rounded-full ring-4 ${isNow ? '-left-[18px] top-3 animate-pulse bg-rose-500 ring-[#eef2ff]' : '-left-[26px] ring-white'} ${isNow ? '' : isBreak ? 'bg-gray-300' : 'bg-[#6366f1]'}`} />
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`flex items-center gap-1.5 text-[11.5px] font-medium ${isNow ? 'text-[#4338ca]' : 'text-gray-500'}`}>
                      <Clock size={11} /> {timeLabel || '—'}
                    </p>
                    <p className="flex min-w-0 items-center gap-1.5">
                      <span className={`truncate text-[13px] font-semibold ${isCompleted ? 'text-gray-500' : 'text-[#0f172a]'}`}>{subject}</span>
                      {showTeacher && (
                        <>
                          <span className="h-3 w-px shrink-0 bg-gray-300" aria-hidden="true" />
                          <span className="truncate text-[11.5px] font-medium text-gray-600">{teacherName}</span>
                        </>
                      )}
                    </p>
                    {location && (
                      <p className="flex items-center gap-1 truncate text-[11.5px] text-gray-600">
                        <MapPin size={11} className="shrink-0" /> {location}
                      </p>
                    )}
                  </div>
                  {isNow ? (
                    <span className="flex shrink-0 items-center gap-1 rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-extrabold tracking-wide text-white shadow-sm shadow-rose-500/30">
                      <span className="h-1.5 w-1.5 animate-ping rounded-full bg-white" />NOW
                    </span>
                  ) : (
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      isCompleted ? 'bg-emerald-500 text-white' : isBreak ? 'bg-gray-500 text-gray-100' : 'bg-[#4f46e5] text-white'
                    }`}>
                      {isCompleted ? 'Completed' : isBreak ? 'Break' : `Period ${session.period || i + 1}`}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 pt-4">
        {hiddenCount > 0 ? (
          <button
            type="button"
            onClick={toggleExpanded}
            aria-expanded={expanded}
            className="rounded-full bg-[#eef2ff] px-3 py-1 text-xs font-bold text-[#4f46e5] hover:bg-[#e0e7ff]"
          >
            {expanded ? 'Show less' : `+${hiddenCount} more`}
          </button>
        ) : <span />}
        <button
          type="button"
          onClick={() => setActiveView?.('routine')}
          className="flex items-center gap-1 text-xs font-bold text-[#4f46e5] hover:underline"
        >
          Full Timetable <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
};

// ── Quick links ───────────────────────────────────────────────────────────
// ── Smart Learning reminders (missed / unfinished work) ─────────────────
// Small progress ring for a reminder (0–100).
const ReminderRing = ({ value, color }) => {
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative h-10 w-10 shrink-0">
      <svg viewBox="0 0 36 36" className="h-10 w-10 -rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="#eef2f7" strokeWidth="3.5" />
        <circle cx="18" cy="18" r={r} fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - Math.min(100, value) / 100)} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[10.5px] font-bold text-[#0f172a]">{value}%</span>
    </div>
  );
};

const chapterLabel = (chapter) => {
  const n = String(chapter || '').match(/(\d+)/);
  return n ? `Chapter ${n[1]}` : String(chapter || '');
};

const SmartLearningReminders = ({ reminders }) => (
  <section className="flex h-full flex-col rounded-2xl bg-white p-3 shadow-sm" aria-label="Smart Learning reminders">
    <div className="-mx-3 -mt-3 mb-2 flex items-center justify-between gap-2 rounded-t-2xl border-b border-gray-100 bg-gray-100 px-3 py-2.5">
      <p className="text-sm font-bold text-[#0f172a]">Smart Learning Reminders</p>
      <Link to="/student/practice-papers" className="text-[11.5px] font-bold text-indigo-600 hover:text-indigo-700">View all →</Link>
    </div>
    {reminders.length === 0 ? (
      <p className="mt-2 text-xs text-[#64748b]">No tryouts yet — your teachers' practice questions will show here.</p>
    ) : (
      <ul className="space-y-2">
        {reminders.slice(0, 2).map((reminder) => {
          const onTrack = reminder.progress >= 70;
          const tone = onTrack
            ? { tag: 'bg-emerald-50 text-emerald-700', ring: '#10b981', btn: 'bg-emerald-600 hover:bg-emerald-700', label: 'On track', action: 'Continue' }
            : reminder.status === 'not_started' && !reminder.progress
              ? { tag: 'bg-red-500 text-white', ring: '#6366f1', btn: 'bg-indigo-600 hover:bg-indigo-700', label: 'New', action: 'Practise now' }
              : { tag: 'bg-amber-50 text-amber-700', ring: '#f59e0b', btn: 'bg-amber-500 hover:bg-amber-600', label: 'Practise again', action: 'Practise' };
          const heading = [reminder.subject || 'General', chapterLabel(reminder.chapter)].filter(Boolean).join(' · ');
          return (
            <li key={reminder.id} className="rounded-xl border border-gray-100 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-[10.5px] font-semibold uppercase tracking-wide text-[#64748b]">{heading}</p>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${tone.tag}`}>{tone.label}</span>
              </div>
              <div className="mt-1.5 flex items-center gap-2.5">
                <ReminderRing value={reminder.progress || 0} color={tone.ring} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold text-[#0f172a]">{reminder.topic || reminder.title}</p>
                  <p className="text-[11px] text-[#64748b]">{reminder.detail || `${reminder.kind} · based on learning progress`}</p>
                </div>
                <Link to={reminder.path} className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold text-white transition ${tone.btn}`}>{tone.action}</Link>
              </div>
            </li>
          );
        })}
      </ul>
    )}
  </section>
);

// ── Recent study materials (upright tablet: fills the space beside Quick Links) ──
const MATERIALS_URL = `${STUDENT_API_BASE}/api/student/materials?page=1&limit=6`;
const safeHttpUrl = (raw) => {
  try {
    const u = new URL(String(raw || ''));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
  } catch {
    return '';
  }
};

const RecentMaterials = ({ className = '' }) => {
  const [materials, setMaterials] = useState(() => peekCachedJson(MATERIALS_URL)?.data?.materials || []);
  const [loading, setLoading] = useState(() => !peekCachedJson(MATERIALS_URL));

  useEffect(() => {
    let cancelled = false;
    fetchCachedJson(MATERIALS_URL, { ttlMs: 2 * 60 * 1000 })
      .then(({ data }) => { if (!cancelled) setMaterials(Array.isArray(data?.materials) ? data.materials : []); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // One row per file, newest first.
  const files = materials.flatMap((m) => (m.attachments || []).map((a) => ({
    key: `${m._id}-${a.url || a.name}`,
    name: a.name || m.chapterTitle || m.title || 'Study material',
    subject: m.subjectName || '',
    chapter: m.chapterTitle || m.topicTitle || '',
    date: m.publishedAt || m.createdAt,
    url: safeHttpUrl(a.url),
    attachment: a,
  }))).slice(0, 4);

  return (
    <div className={`flex h-full flex-col rounded-2xl bg-white p-4 shadow-sm ${className}`}>
      <div className="-mx-4 -mt-4 mb-3 flex items-center justify-between gap-2 rounded-t-2xl border-b border-gray-100 bg-gray-100 px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-bold text-[#0f172a]"><BookOpen size={16} className="text-[#4f46e5]" aria-hidden="true" /> Recent Study Materials</h2>
        <Link to="/student/study-materials" className="text-[11.5px] font-bold text-indigo-600 hover:text-indigo-700">View all →</Link>
      </div>
      {loading ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="h-10 animate-pulse rounded-lg bg-gray-100" />)}</div>
      ) : files.length === 0 ? (
        <p className="text-xs text-[#64748b]">No study materials shared yet.</p>
      ) : (
        <ul className="space-y-1.5">
          {files.map((f) => {
            const content = (
              <>
                <FileTypeIcon kind={fileKindOf(f.attachment)} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-[#0f172a]">{f.name}</span>
                  <span className="block truncate text-[11px] text-[#64748b]">{[f.subject, f.chapter].filter(Boolean).join(' · ')}</span>
                </span>
                {f.date && <span className="shrink-0 text-[10.5px] text-[#94a3b8]">{new Date(f.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>}
              </>
            );
            return (
              <li key={f.key}>
                {f.url ? (
                  <a href={f.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2.5 rounded-lg p-1.5 transition hover:bg-gray-50">{content}</a>
                ) : (
                  <Link to="/student/study-materials" className="flex items-center gap-2.5 rounded-lg p-1.5 transition hover:bg-gray-50">{content}</Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

// Shown (and fetched) only on an upright tablet: 768px – 1023px wide.
const TABLET_PORTRAIT_QUERY = '(min-width: 768px) and (max-width: 1023.98px)';
const useTabletPortrait = () => {
  const get = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(TABLET_PORTRAIT_QUERY).matches;
  const [match, setMatch] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(TABLET_PORTRAIT_QUERY);
    const onChange = () => setMatch(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);
  return match;
};
const TabletRecentMaterials = () => (useTabletPortrait() ? <RecentMaterials /> : null);

// Every page that can appear as a quick link
const QUICK_LINK_CATALOG = {
  attendance: { label: 'Attendance', icon: CalendarCheck, color: 'bg-emerald-600' },
  exams: { label: 'Exams', icon: FileText, color: 'bg-blue-600' },
  'lesson-plan-status': { label: 'Syllabus', icon: BookOpen, color: 'bg-sky-500' },
  holidays: { label: 'Holidays', icon: CalendarDays, color: 'bg-amber-500' },
  noticeboard: { label: 'Notice Board', icon: Bell, color: 'bg-red-600' },
  chat: { label: 'Messages', icon: MessageSquare, color: 'bg-indigo-600' },
  'smart-learning-courses': { label: 'My Subjects', icon: GraduationCap, color: 'bg-violet-600' },
  learning: { label: 'AI Tutor', icon: Brain, color: 'bg-fuchsia-600' },
  'study-materials': { label: 'Materials', icon: BookOpen, color: 'bg-teal-600' },
  assignments: { label: 'Assignments', icon: ClipboardList, color: 'bg-orange-500' },
  'practice-papers': { label: 'Practice', icon: Target, color: 'bg-rose-500' },
  results: { label: 'Results', icon: BarChart3, color: 'bg-cyan-600' },
  routine: { label: 'Timetable', icon: Clock, color: 'bg-lime-600' },
  'admit-cards': { label: 'Admit Cards', icon: FileBadge, color: 'bg-slate-600' },
  meetings: { label: 'PTM', icon: Video, color: 'bg-pink-600' },
  achievements: { label: 'Achievements', icon: Trophy, color: 'bg-yellow-500' },
  'excuse-letter': { label: 'Leave Letters', icon: FileText, color: 'bg-purple-600' },
  teacherfeedback: { label: 'Feedback', icon: Star, color: 'bg-amber-600' },
};
const DEFAULT_QUICK_LINKS = ['attendance', 'exams', 'lesson-plan-status', 'holidays', 'noticeboard', 'chat'];

const QuickLinks = ({ setActiveView }) => {
  const { unreadChatCount, notifications, moduleSeenState, chatSeenCount } = useStudentDashboard();
  const countFor = (key) => getStudentModuleNotificationCount(notifications, key, unreadChatCount, moduleSeenState, chatSeenCount);

  // Pages with something new first, then the student's most-used pages, then defaults
  const links = useMemo(() => {
    const keys = Object.keys(QUICK_LINK_CATALOG);
    const withNews = keys.filter((k) => countFor(k) > 0);
    const used = getRankedPages().filter((k) => QUICK_LINK_CATALOG[k]);
    const order = [...new Set([...withNews, ...used, ...DEFAULT_QUICK_LINKS])].slice(0, 6);
    return order.map((key) => ({ key, ...QUICK_LINK_CATALOG[key], badge: countFor(key) }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifications, moduleSeenState, unreadChatCount, chatSeenCount]);

  return (
    <div className="flex h-full flex-col rounded-2xl bg-white p-4 shadow-sm">
      <div className="-mx-4 -mt-4 mb-3 flex items-center gap-2 rounded-t-2xl border-b border-gray-100 bg-gray-100 px-4 py-3">
        <Compass size={16} className="text-[#4f46e5]" aria-hidden="true" />
        <h2 className="text-sm font-bold text-[#0f172a]">Quick Links</h2>
        <span className="ml-auto text-[10.5px] font-medium text-gray-500">Based on your activity</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {links.map(({ key, label, icon: Icon, color, badge }) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveView?.(key)}
            className="relative flex flex-col items-center gap-2 rounded-2xl border border-gray-50 bg-gray-50/60 p-3 text-center transition-colors hover:bg-gray-100"
          >
            {badge > 0 && (
              <span className="absolute right-2 top-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[11.5px] font-bold text-white">
                {badge > 9 ? '9+' : badge}
              </span>
            )}
            <span className={`flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-md ${color}`}>
              <Icon size={24} />
            </span>
            <span className="text-[12.5px] font-semibold leading-tight text-[#374151]">{label}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

const ProgressTrendChart = () => {
  const { data: chartData, loading, error, reload } = useCardData(
    `${API_BASE}/api/exam/results/me`,
    (r) => {
      const results = r?.data?.data || [];
      return [...results]
        .filter((x) => x.marks != null && x.examId?.date)
        .sort((a, b) => new Date(a.examId.date) - new Date(b.examId.date))
        .slice(-10)
        .map((x) => ({
          name: x.examId?.title
            ? x.examId.title.slice(0, 12)
            : new Date(x.examId.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          marks: Number(x.marks),
          subject: x.examId?.subject || '',
        }));
    }
  );

  if (error) return <CardError label="Score Trend" onRetry={reload} />;
  if (loading || !chartData || chartData.length < 2) return null;

  return (
    <div className="rounded-2xl border border-amber-100 bg-gradient-to-br from-amber-50 to-orange-50 p-4 shadow-sm">
      <p className="mb-3 text-sm font-bold text-[#0f172a]">Score Trend</p>
      <ResponsiveContainer width="100%" height={140}>
        <LineChart data={chartData} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#fde68a" />
          <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#b45309' }} />
          <YAxis tick={{ fontSize: 10, fill: '#b45309' }} domain={[0, 100]} />
          <ReTooltip
            contentStyle={{ borderRadius: 8, fontSize: 12, border: '1px solid #fde68a' }}
            formatter={(v) => [`${v} marks`, 'Score']}
          />
          <Line
            type="monotone"
            dataKey="marks"
            stroke="#b45309"
            strokeWidth={2.5}
            dot={{ r: 4, fill: '#b45309', strokeWidth: 0 }}
            activeDot={{ r: 6 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
};

const CALIBRATION_META = {
  overconfident: { label: 'Overconfident', color: 'text-amber-700 bg-amber-100' },
  underconfident: { label: 'Underconfident', color: 'text-sky-700 bg-sky-100' },
  calibrated: { label: 'Well calibrated', color: 'text-emerald-700 bg-emerald-100' },
  insufficient_data: { label: 'Not enough data', color: 'text-gray-500 bg-gray-100' },
};

// Learner confidence calibration: the student's own self-rating vs. their actual
// mastery score per topic (see backend/services/confidenceTrackingService.js).
const ConfidenceCalibrationCard = () => {
  const { data: profile, loading, error, reload } = useCardData(
    `${API_BASE}/api/confidence/profile`,
    (r) => r?.data || null
  );

  if (error) return <CardError label="Confidence Calibration" onRetry={reload} />;
  if (loading || !profile || !profile.topics?.length) return null;

  const overall = CALIBRATION_META[profile.overallLabel] || CALIBRATION_META.insufficient_data;

  return (
    <div className="rounded-2xl border border-rose-100 bg-gradient-to-br from-rose-50 to-pink-50 p-4 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-bold text-[#0f172a]">Confidence Calibration</p>
        <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-bold ${overall.color}`}>{overall.label}</span>
      </div>
      <p className="mb-3 text-xs text-[#64748b]">How your self-rated confidence compares to your actual mastery</p>
      <div className="space-y-2">
        {profile.topics.slice(0, 5).map((t) => {
          const meta = CALIBRATION_META[t.calibrationLabel] || CALIBRATION_META.insufficient_data;
          return (
            <div key={`${t.subject}-${t.topicId}`} className="flex items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-1.5">
              <span className="truncate text-xs font-semibold text-[#0f172a]">{t.topicTitle || t.topicId}</span>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-bold ${meta.color}`}>{meta.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const LEARNING_STYLE_META = {
  visual: { label: 'Visual', emoji: '🖼️' },
  reading: { label: 'Reading', emoji: '📖' },
  'hands-on': { label: 'Hands-on', emoji: '✍️' },
  listening: { label: 'Guided/Verbal', emoji: '💬' },
};

// Learning style detection: which tutor content format the student actually
// engages with most, compared against their self-reported preference.
// See backend/services/learningStyleService.js.
const LearningStyleCard = () => {
  const { data: profile, loading, error, reload } = useCardData(
    `${API_BASE}/api/learning-style/me`,
    (r) => r?.data || null
  );

  if (error) return <CardError label="Learning Style" onRetry={reload} />;
  if (loading || !profile || profile.dataStatus !== 'available') return null;

  const meta = LEARNING_STYLE_META[profile.detectedStyle] || { label: profile.detectedStyle, emoji: '✨' };

  return (
    <div className="rounded-2xl border border-cyan-100 bg-gradient-to-br from-cyan-50 to-sky-50 p-4 shadow-sm">
      <p className="mb-1 text-sm font-bold text-[#0f172a]">Your Learning Style</p>
      <p className="mb-3 text-xs text-[#64748b]">Based on which study modes you actually use most</p>
      <div className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2.5">
        <span className="text-2xl">{meta.emoji}</span>
        <div>
          <p className="text-sm font-bold text-[#0f172a]">{meta.label}</p>
          <p className="text-[12.5px] text-[#64748b]">{profile.confidence}% of your recent sessions</p>
        </div>
      </div>
      {profile.selfReported && profile.agreesWithSelfReport === false && (
        <p className="mt-2 text-[12.5px] text-[#64748b]">
          You told us you prefer <strong>{LEARNING_STYLE_META[profile.selfReported]?.label || profile.selfReported}</strong> — worth trying those modes more often!
        </p>
      )}
    </div>
  );
};

// Help-seeking behaviour — how often the student reaches for Homework Help,
// the quiz misconception explainer, or signals they're stuck, in their own
// words ("I don't know" etc). See backend/services/helpSeekingService.js.
const HelpSeekingCard = () => {
  const { data: profile, loading, error, reload } = useCardData(
    `${API_BASE}/api/help-seeking/profile`,
    (r) => r?.data || null
  );

  if (error) return <CardError label="Help-Seeking" onRetry={reload} />;
  if (loading || !profile || !profile.totalEvents) return null;

  return (
    <div className="rounded-2xl border border-teal-100 bg-gradient-to-br from-teal-50 to-emerald-50 p-4 shadow-sm">
      <p className="mb-1 text-sm font-bold text-[#0f172a]">Asking For Help</p>
      <p className="mb-3 text-xs text-[#64748b]">Last {profile.sinceDays} days — reaching out is a strength, not a weakness</p>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-white/70 px-2 py-2">
          <p className="text-lg font-bold text-[#0f172a]">{profile.homeworkHelpUsed}</p>
          <p className="text-[11.5px] text-[#64748b]">Homework help</p>
        </div>
        <div className="rounded-lg bg-white/70 px-2 py-2">
          <p className="text-lg font-bold text-[#0f172a]">{profile.misconceptionExplainerUsed}</p>
          <p className="text-[11.5px] text-[#64748b]">Mistakes explained</p>
        </div>
        <div className="rounded-lg bg-white/70 px-2 py-2">
          <p className="text-lg font-bold text-[#0f172a]">{profile.stuckSignals}</p>
          <p className="text-[11.5px] text-[#64748b]">Times stuck</p>
        </div>
      </div>
      {profile.topSubjects?.length > 0 && (
        <p className="mt-2 text-[12.5px] text-[#64748b]">Most often in {profile.topSubjects[0].subject}</p>
      )}
    </div>
  );
};

const TimeBySubjectCard = () => {
  const { data, loading, error, reload } = useCardData(
    `${API_BASE}/api/student-dashboard/time-by-subject`,
    (r) => r?.data?.data || []
  );
  if (error) return <CardError label="Time Spent by Subject" onRetry={reload} />;
  if (loading || !data || !data.length) return null;
  const max = Math.max(...data.map((d) => d.totalMinutes), 1);
  return (
    <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm">
      <p className="mb-3 text-sm font-bold text-[#0f172a]">Time Spent by Subject</p>
      <div className="space-y-2">
        {data.slice(0, 5).map((d) => (
          <div key={d.subject}>
            <div className="flex justify-between text-xs text-[#64748b] mb-1">
              <span className="font-medium">{d.subject}</span>
              <span className="text-[#64748b]">{d.totalMinutes}m</span>
            </div>
            <div className="h-1.5 rounded-full bg-gray-100 overflow-hidden">
              <div className="h-full rounded-full bg-emerald-200" style={{ width: `${(d.totalMinutes / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const FlashcardStatsCard = () => {
  const { data, loading, error, reload } = useCardData(
    `${API_BASE}/api/student-dashboard/flashcard-stats`,
    (r) => r?.data?.data || null
  );
  if (error) return <CardError label="Flashcard Recall" onRetry={reload} />;
  if (loading || !data || data.totalAttempts === 0) return null;
  return (
    <div className="rounded-2xl border border-amber-100 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between mb-3">
        <p className="text-sm font-bold text-[#0f172a]">Flashcard Recall</p>
        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-700">{data.overallRate}% recall</span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden mb-3">
        <div className="h-full rounded-full bg-amber-200" style={{ width: `${data.overallRate}%` }} />
      </div>
      <div className="space-y-1.5">
        {data.byTopic.slice(0, 3).map((t) => (
          <div key={t.topicId} className="flex items-center justify-between text-xs">
            <span className="text-[#64748b] truncate max-w-[65%]">{t.topicTitle}</span>
            <span className={`font-semibold ${t.recallRate >= 70 ? 'text-emerald-600' : t.recallRate >= 40 ? 'text-amber-600' : 'text-red-500'}`}>{t.recallRate}%</span>
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11.5px] text-[#64748b]">{data.totalAttempts} total flashcard attempts</p>
    </div>
  );
};

/** Full-grid placeholder shown on the first load, before the dashboard data
 *  resolves — keeps the page shape stable instead of a staggered pop-in. */
const DashboardSkeleton = () => (
  <div className="space-y-3 p-3" aria-hidden="true">
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
      <Skeleton className="h-[280px] rounded-2xl lg:col-span-2" />
      <Skeleton className="h-[280px] rounded-2xl" />
    </div>
    <Skeleton className="h-16 w-full rounded-2xl" />
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}
    </div>
  </div>
);

const FIRST_RUN_LINKS = [
  { to: '/student/learning', icon: Compass, label: 'Open the Learning hub', desc: 'Start a lesson or ask the AI tutor' },
  { to: '/student/assignments', icon: ClipboardList, label: 'Check your assignments', desc: 'See what your teachers have set' },
  { to: '/student/routine', icon: CalendarDays, label: 'View your timetable', desc: 'Know what class is next' },
  { to: '/student/materials', icon: BookOpen, label: 'Browse study materials', desc: 'Notes and resources from teachers' },
];

/** Shown to a brand-new student whose account has no attendance, results or
 *  activity yet — so the dashboard explains what will fill it and where to begin
 *  instead of rendering a screen of empty cards. */
const FirstRunDashboard = () => (
  <EmptyState
    icon={Compass}
    title="Your dashboard is getting ready"
    description="Progress, streaks and results will appear here as you attend classes and use the portal. Here's where to start:"
    action={
      <div className="mt-2 grid w-full max-w-md grid-cols-1 gap-2 sm:grid-cols-2">
        {FIRST_RUN_LINKS.map(({ to, icon: Icon, label, desc }) => (
          <Link
            key={to}
            to={to}
            className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-amber-300 hover:bg-amber-50/40"
          >
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
              <Icon className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>
              <span className="block text-sm font-semibold text-[#0f172a]">{label}</span>
              <span className="block text-xs text-slate-500">{desc}</span>
            </span>
          </Link>
        ))}
      </div>
    }
  />
);

const DashboardHome = ({ setActiveView }) => {
  const { loading, error, stats, recentAttendance, smartLearningReminders } = useStudentDashboard();

  const isNewStudent = useMemo(() => (
    !loading && !error && stats
    && (stats.totalClasses || 0) === 0
    && (stats.achievements || 0) === 0
    && (!recentAttendance || recentAttendance.length === 0)
  ), [loading, error, stats, recentAttendance]);

  if (loading) return <DashboardSkeleton />;

  // 12px (p-3 / gap-3) everywhere — the same inset the floating sidebar and
  // header use, so every card edge lines up with them.
  return (
    <div className="relative space-y-3 p-3">
      {/* Hero + Today's Schedule */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <HeroCard />
        </div>
        {/* 2×2 stat cards stretch to the hero card's height */}
        <QuickStats square />
      </div>

      {isNewStudent ? (
        <FirstRunDashboard />
      ) : (
        <>
          {/* Smart Learning reminders + streak + Quick Links */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            <SmartLearningReminders reminders={smartLearningReminders} />
            <TodaySchedule setActiveView={setActiveView} />
            <QuickLinks setActiveView={setActiveView} />
            {/* Upright tablet only: fills the empty space beside Quick Links in the 2-column grid */}
            <TabletRecentMaterials />
          </div>

          {/* Progress Trend */}
          <ProgressTrendChart />

          {/* Confidence calibration — self-rating vs. actual mastery, per topic */}
          <ConfidenceCalibrationCard />

          {/* Learning style — detected content-format preference vs. self-report */}
          <LearningStyleCard />

          {/* Help-seeking behaviour — the student's own pattern */}
          <HelpSeekingCard />

          {/* Learning-analytics cards — each renders only when it has data */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <TimeBySubjectCard />
            <FlashcardStatsCard />
          </div>
        </>
      )}
    </div>
  );
};

export default DashboardHome;
export { RecentMaterials, TabletRecentMaterials };
