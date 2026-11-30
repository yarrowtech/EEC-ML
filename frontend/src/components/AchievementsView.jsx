import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award, Calendar, ChevronRight, CircleSlash, Download, GraduationCap, LayoutGrid, Loader2, Maximize2, Medal,
  Search, Sparkles, Trophy, X, Zap, Filter, ChevronDown,
} from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import toast from 'react-hot-toast';
import { fetchCachedJson, peekCachedJson } from '../utils/studentApiCache';
import { useStudentDashboard } from './StudentDashboardContext';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
const STUDENT_ACHIEVEMENTS_ENDPOINT = `${API_BASE}/api/student/auth/achievements`;
const STUDENT_ACHIEVEMENTS_CACHE_TTL_MS = 2 * 60 * 1000;

const isImageUrl = (url = '') => /\.(jpe?g|png|webp|gif|heic|heif)(\?|$)/i.test(String(url));

const formatDate = (value) => {
  if (!value) return 'N/A';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value);
  return dt.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
};

const CATEGORY_META = {
  Academic: { label: 'Academic', Icon: GraduationCap, tint: '#8b5cf6' },
  Sports: { label: 'Sports', Icon: Zap, tint: '#10b981' },
  'Extra-Curricular': { label: 'Extra-Curricular', Icon: Sparkles, tint: '#f59e0b' },
  Other: { label: 'Other', Icon: Award, tint: '#64748b' },
};
const getCategoryMeta = (category) => CATEGORY_META[category] || CATEGORY_META.Other;

const CATEGORY_FILTERS = ['all', 'Academic', 'Sports', 'Extra-Curricular', 'Other'];

const sessionKey = (session) => String(session || '').trim().toLowerCase().replace(/\s*[-–—]\s*/g, '-');
const displayClassName = (value) => {
  const name = String(value || '').trim();
  return name && !/^class\b/i.test(name) ? `Class ${name}` : name;
};

const resolveAchievementId = (item, idx) => String(item?._id || item?.id || idx);

/* ------------------------------------------------------------------ */
/*  Primitives                                                         */
/* ------------------------------------------------------------------ */

const EmptyState = ({ Icon = CircleSlash, title, hint }) => (
  <div className="flex flex-col items-center justify-center gap-2 rounded-[24px] border border-dashed border-slate-300/80 bg-white/40 px-6 py-14 text-center">
    <Icon className="h-7 w-7 text-slate-300" strokeWidth={1.75} />
    <p className="text-sm font-semibold text-slate-500">{title}</p>
    {hint && <p className="max-w-xs text-xs text-slate-400">{hint}</p>}
  </div>
);

/* ------------------------------------------------------------------ */
/*  Certificate (uploaded image/PDF, or a generated one)               */
/* ------------------------------------------------------------------ */

const isPdfUrl = (url = '') => /\.pdf(\?|$)/i.test(String(url));
const CERTIFICATE_EXTENSIONS = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

const saveCertificate = (url, filename) => {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
};

const renderCertificateImage = ({ item, studentName, schoolName, classTeacherName, principalName, logo }) => {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 848;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Certificate canvas is unavailable');

  const width = canvas.width;
  const height = canvas.height;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#5b21b6';
  for (const x of [0, width]) {
    for (const y of [0, height]) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (x === 0 ? 145 : -145), y);
      ctx.lineTo(x, y + (y === 0 ? 145 : -145));
      ctx.fill();
    }
  }
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, width - 48, height - 48);

  ctx.textAlign = 'center';
  const text = (value, x, y, font, color = '#4c1d95', maxWidth = 980) => {
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(value, x, y, maxWidth);
  };
  const center = width / 2;
  text(schoolName || '', center, 120, 'bold 38px Georgia');
  if (logo?.complete && logo.naturalWidth && logo.naturalHeight) {
    const scale = Math.min(106 / logo.naturalWidth, 86 / logo.naturalHeight);
    const logoWidth = logo.naturalWidth * scale;
    ctx.drawImage(logo, center - logoWidth / 2, 145, logoWidth, logo.naturalHeight * scale);
  }
  text('Certificate', center, 302, 'bold 66px Georgia');
  text('of Achievement', center, 347, 'bold 32px Georgia');
  text('This is to certify that', center, 417, '24px sans-serif', '#475569');
  text(studentName || 'Student', center, 481, 'italic bold 48px Georgia', '#6d28d9');
  text('has been awarded', center, 534, '24px sans-serif', '#475569');
  text(item?.title || 'Achievement', center, 586, 'bold 36px sans-serif', '#0f172a');
  text(`on ${formatDate(item?.date)}.`, center, 629, '24px sans-serif', '#475569');

  const signature = (name, role, x) => {
    text(name || '', x, 723, 'italic bold 28px Georgia', '#5b21b6', 310);
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x - 155, 738);
    ctx.lineTo(x + 155, 738);
    ctx.stroke();
    text(role, x, 768, '22px sans-serif', '#475569');
  };
  signature(classTeacherName, 'Class Teacher', 315);
  signature(principalName, 'Principal', 885);
  return canvas.toDataURL('image/png');
};

const GeneratedCertificate = React.forwardRef(({ item, studentName, schoolName, schoolLogo, classTeacherName, principalName }, ref) => (
  <div ref={ref} className="relative aspect-[1.414/1] w-full overflow-hidden rounded-lg bg-white text-[#0f172a]">
    {/* violet corners + gold frame */}
    <div className="absolute -left-10 -top-10 h-24 w-24 rotate-45 bg-[#5b21b6]" />
    <div className="absolute -right-10 -top-10 h-24 w-24 rotate-45 bg-[#5b21b6]" />
    <div className="absolute -bottom-10 -left-10 h-24 w-24 rotate-45 bg-[#5b21b6]" />
    <div className="absolute -bottom-10 -right-10 h-24 w-24 rotate-45 bg-[#5b21b6]" />
    <div className="absolute inset-2 rounded-md border-2 border-[#fbbf24]" />
    <div className="relative flex h-full flex-col items-center justify-center px-[10%] text-center">
      {/* School name arched over the logo (like a board certificate) */}
      {schoolName ? (
        <div className="relative -mb-[2%] w-[78%]">
          <svg viewBox="0 0 400 110" className="w-full" aria-label={schoolName} role="img">
            <defs>
              <path id="cert-school-arc" d="M 8 102 Q 200 -8 392 102" />
            </defs>
            <text fill="#4c1d95" fontFamily="'Old English Text MT', 'UnifrakturMaguntia', Georgia, serif" fontWeight="700" fontSize={Math.max(11, Math.min(26, Math.floor(430 / (schoolName.length * 0.6))))} letterSpacing="0.5">
              <textPath href="#cert-school-arc" startOffset="50%" textAnchor="middle">{schoolName}</textPath>
            </text>
          </svg>
          {schoolLogo
            ? <img src={schoolLogo} alt="" crossOrigin="anonymous" className="absolute bottom-[2%] left-1/2 h-[46%] w-auto -translate-x-1/2 object-contain" />
            : <Trophy className="absolute bottom-[4%] left-1/2 h-[38%] w-auto -translate-x-1/2 text-[#f59e0b]" strokeWidth={1.8} />}
        </div>
      ) : (
        <Trophy className="h-[9%] w-[9%] text-[#f59e0b]" strokeWidth={1.8} />
      )}
      <p className="mt-1 text-[clamp(14px,4.2cqw,30px)] font-extrabold leading-none text-[#4c1d95]" style={{ fontSize: 'clamp(14px, 3.4vw, 26px)' }}>Certificate</p>
      <p className="text-[clamp(10px,1.8vw,15px)] font-bold text-[#4c1d95]">of Achievement</p>
      <p className="mt-2 text-[clamp(8px,1.2vw,11px)] text-[#475569]">This is to certify that</p>
      <p className="mt-1 border-b border-[#c4b5fd] px-4 pb-0.5 font-serif text-[clamp(13px,2.6vw,22px)] italic font-bold text-[#6d28d9]">{studentName || 'Student'}</p>
      <p className="mt-2 text-[clamp(8px,1.2vw,11px)] text-[#475569]">has been awarded</p>
      <p className="text-[clamp(9px,1.4vw,13px)] font-bold text-[#0f172a]">{item?.title || 'Achievement'}</p>
      <p className="text-[clamp(8px,1.2vw,11px)] text-[#475569]">on {formatDate(item?.date)}.</p>
      <div className="mt-[4%] flex w-full items-end justify-between text-[clamp(7px,1vw,10px)] text-[#475569]">
        <span className="flex flex-col items-center">
          <span className="px-3 font-serif font-semibold italic text-[#5b21b6]">{classTeacherName || ' '}</span>
          <span className="border-t border-[#94a3b8] px-3 pt-0.5">Class Teacher</span>
        </span>
        <span className="flex flex-col items-center">
          <span className="px-3 font-serif font-semibold italic text-[#5b21b6]">{principalName || ' '}</span>
          <span className="border-t border-[#94a3b8] px-3 pt-0.5">Principal</span>
        </span>
      </div>
    </div>
  </div>
));
GeneratedCertificate.displayName = 'GeneratedCertificate';

/* ------------------------------------------------------------------ */
/*  View                                                               */
/* ------------------------------------------------------------------ */

const AchievementsView = () => {
  const { profile } = useStudentDashboard() || {};
  const [classTeacherName, setClassTeacherName] = useState(() => peekCachedJson(`${API_BASE}/api/student/auth/class-teacher`)?.data?.teacher?.name || '');
  useEffect(() => {
    fetchCachedJson(`${API_BASE}/api/student/auth/class-teacher`, { ttlMs: 5 * 60 * 1000 })
      .then(({ data }) => setClassTeacherName(data?.teacher?.name || ''))
      .catch(() => {});
  }, []);
  const [student, setStudent] = useState(null);
  const [academicContext, setAcademicContext] = useState(null);
  const [achievements, setAchievements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const fetchAchievements = async () => {
      setLoading(true);
      setError('');
      try {
        const token = localStorage.getItem('token');
        if (!token) throw new Error('Please login again.');
        const { data } = await fetchCachedJson(STUDENT_ACHIEVEMENTS_ENDPOINT, {
          ttlMs: STUDENT_ACHIEVEMENTS_CACHE_TTL_MS,
          fetchOptions: {
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          },
        });
        setStudent(data?.student || null);
        setAcademicContext(data?.academicContext || null);
        setAchievements(Array.isArray(data?.achievements) ? data.achievements : []);
      } catch (err) {
        setError(err.message || 'Unable to load achievements');
        setStudent(null);
        setAchievements([]);
      } finally {
        setLoading(false);
      }
    };
    fetchAchievements();
  }, []);

  return (
    <AchievementGallery
      achievements={achievements}
      academicContext={academicContext}
      student={student}
      profile={profile}
      classTeacherName={classTeacherName}
      loading={loading}
      error={error}
    />
  );
};

export const AchievementGallery = ({
  achievements, academicContext, student, profile, classTeacherName, loading, error, onRetry, fetchUploadedCertificate, isParent = false,
}) => {
  const location = useLocation();
  const targetAchievementId = new URLSearchParams(location.search).get('achievementId') || '';
  const Container = isParent ? 'section' : 'main';
  const [selectedSessions, setSelectedSessions] = useState(null); // null = current session
  const [searchOpen, setSearchOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const certRef = useRef(null);
  const certBigRef = useRef(null);
  const filterRef = useRef(null);
  useEffect(() => {
    if (!filterOpen) return undefined;
    const onDown = (e) => { if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setFilterOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [filterOpen]);

  const withIds = useMemo(
    () => achievements.map((item, idx) => ({ item, id: resolveAchievementId(item, idx) })),
    [achievements],
  );
  const targetSession = sessionKey(withIds.find(({ id }) => id === targetAchievementId)?.item?.session);
  const sessionOptions = useMemo(() => {
    const options = new Map();
    const add = (session, className) => {
      const key = sessionKey(session);
      if (!key) return;
      const option = options.get(key) || { key, session, classes: new Set() };
      const name = displayClassName(className);
      if (name) option.classes.add(name);
      options.set(key, option);
    };
    add(academicContext?.activeSession, academicContext?.className || student?.grade);
    achievements.forEach((a) => add(a?.session, a?.className));
    (academicContext?.history || []).forEach((h) => add(h.session, h.className));
    return [...options.values()].map((o) => ({
      key: o.key,
      label: [...o.classes].join(', ') || o.session,
    }));
  }, [achievements, academicContext, student?.grade]);
  const selectedSessionKeys = useMemo(
    () => {
      if (selectedSessions) return selectedSessions;
      if (targetSession) return [targetSession];
      // Default: the school's active session (falls back to the newest one listed)
      const activeKey = sessionKey(academicContext?.activeSession);
      if (activeKey && sessionOptions.some((o) => o.key === activeKey)) return [activeKey];
      return sessionOptions[0] ? [sessionOptions[0].key] : [];
    },
    [selectedSessions, targetSession, sessionOptions, academicContext?.activeSession]
  );
  const inSelectedSession = useCallback(
    (item) => !sessionOptions.length || !item?.session || selectedSessionKeys.includes(sessionKey(item.session)),
    [selectedSessionKeys, sessionOptions.length],
  );

  const counts = useMemo(() => {
    const scoped = achievements.filter(inSelectedSession);
    const c = { all: scoped.length };
    scoped.forEach((item) => { const k = item?.category || 'Other'; c[k] = (c[k] || 0) + 1; });
    return c;
  }, [achievements, inSelectedSession]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return withIds.filter(({ item }) => {
      const matchesCategory = categoryFilter === 'all' || (item?.category || 'Other') === categoryFilter;
      const matchesQuery = !q || [item?.title, item?.description, item?.category].some((v) => String(v || '').toLowerCase().includes(q));
      return matchesCategory && matchesQuery && inSelectedSession(item);
    });
  }, [withIds, categoryFilter, query, inSelectedSession]);

  // Deep link (?achievementId=…) selects that achievement; otherwise the first in view
  useEffect(() => {
    if (targetAchievementId && withIds.some((x) => x.id === targetAchievementId)) setSelectedId(targetAchievementId);
  }, [targetAchievementId, withIds]);
  useEffect(() => {
    setSelectedId((current) => visible.some((x) => x.id === current) ? current : visible[0]?.id || '');
  }, [visible]);

  const selected = withIds.find((x) => x.id === selectedId)?.item || null;
  const certUrl = selected?.certificateUrl || '';

  const downloadCertificate = async () => {
    if (!selected || downloading) return;
    const filename = String(selected.title || 'certificate').replace(/[^\w-]+/g, '_');
    setDownloading(true);
    try {
      if (certUrl) {
        const response = await (fetchUploadedCertificate ? fetchUploadedCertificate(selected) : fetch(certUrl));
        if (!response.ok) throw new Error('Unable to fetch uploaded certificate');
        const blob = await response.blob();
        const extension = CERTIFICATE_EXTENSIONS[blob.type]
          || certUrl.match(/\.(pdf|jpe?g|png|webp|gif|heic|heif)(?:[?#]|$)/i)?.[1]
          || 'pdf';
        const url = URL.createObjectURL(blob);
        try {
          saveCertificate(url, `${filename}.${extension}`);
        } finally {
          setTimeout(URL.revokeObjectURL.bind(URL, url), 1000);
        }
        return;
      }

      const preview = (fullscreen ? certBigRef : certRef).current;
      const image = renderCertificateImage({
        item: selected,
        studentName: student?.name,
        schoolName: profile?.schoolName,
        classTeacherName,
        principalName: profile?.principalName,
        logo: preview?.querySelector('img'),
      });
      saveCertificate(image, `${filename}.png`);
    } catch {
      toast.error(certUrl ? 'Unable to retrieve the uploaded certificate.' : 'Unable to render the certificate image.');
    } finally {
      setDownloading(false);
    }
  };

  const certificateBody = (big = false) => (
    certUrl && isImageUrl(certUrl) ? (
      <img src={certUrl} alt={`${selected?.title || 'Achievement'} certificate`} className={`w-full rounded-lg object-contain ${big ? 'max-h-[85vh]' : ''}`} />
    ) : certUrl && isPdfUrl(certUrl) ? (
      <iframe src={certUrl} title="Certificate" className={`w-full rounded-lg border-0 ${big ? 'h-[85vh]' : 'aspect-[1.414/1]'}`} />
    ) : (
      <GeneratedCertificate ref={big ? certBigRef : certRef} item={selected} studentName={student?.name} schoolName={String(profile?.schoolName || '').trim()} schoolLogo={String(profile?.schoolLogo || '').trim()} classTeacherName={classTeacherName} principalName={String(profile?.principalName || '').trim()} />
    )
  );

  return (
    <Container aria-label="Achievements" className="m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-[#f8f9fd] p-4 text-slate-900 shadow-sm sm:rounded-3xl sm:px-5">
      {/* Title on the left; filter + search on the right */}
      <div className="mb-3 flex shrink-0 flex-wrap items-center gap-2">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-violet-600 text-white"><Trophy className="h-4.5 w-4.5" /></span>
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight sm:text-xl">Achievements</h1>
          {categoryFilter !== 'all' && <p className="text-[11px] font-medium text-violet-700">{getCategoryMeta(categoryFilter).label}</p>}
        </div>
        <div className={`ml-auto flex items-center justify-end gap-2 ${searchOpen ? 'w-full sm:w-auto' : ''}`}>
          {/* Search: icon first; tapping it opens the box */}
          {searchOpen ? (
            <label className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
              <span className="sr-only">Search achievements</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQuery(''); setSearchOpen(false); } }} placeholder="Search achievements..." className="w-full rounded-full border border-slate-200 bg-white py-1.5 pl-9 pr-8 text-xs outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-100" />
              <button type="button" onClick={() => { setQuery(''); setSearchOpen(false); }} aria-label="Close search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:text-slate-600"><X className="h-3.5 w-3.5" /></button>
            </label>
          ) : (
            <button type="button" onClick={() => setSearchOpen(true)} aria-label="Search achievements" title="Search" className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50">
              <Search className="h-4 w-4" />
            </button>
          )}
          <div ref={filterRef} className="relative">
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={filterOpen}
              aria-label="Filter achievements"
              title="Filter"
              className={`relative grid h-9 w-9 place-items-center rounded-full border shadow-sm transition ${filterOpen || categoryFilter !== 'all' ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              <Filter className="h-4 w-4" />
              {categoryFilter !== 'all' && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-violet-600" />}
            </button>
            {filterOpen && (
              <div role="menu" aria-label="Achievement categories" className="absolute right-0 top-full z-30 mt-2 w-52 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {CATEGORY_FILTERS.filter((cat) => cat === 'all' || counts[cat]).map((cat) => {
                  const active = categoryFilter === cat;
                  const Icon = cat === 'all' ? LayoutGrid : getCategoryMeta(cat).Icon;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => { setCategoryFilter(cat); setFilterOpen(false); }}
                      className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${active ? 'bg-violet-700 text-white' : 'text-slate-700 hover:bg-violet-50'}`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="flex-1">{cat === 'all' ? 'All' : getCategoryMeta(cat).label}</span>
                      <span className={`rounded-full px-1.5 text-[10px] ${active ? 'bg-white/25' : 'bg-slate-100 text-slate-500'}`}>{counts[cat] || 0}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {sessionOptions.length > 0 && (
            <details className="relative min-w-0">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-800">
                <span className="max-w-[11rem] truncate">
                  {sessionOptions.filter((o) => selectedSessionKeys.includes(o.key)).map((o) => o.label).join(', ') || 'Select classes'}
                </span>
                <ChevronDown size={14} aria-hidden="true" className="shrink-0" />
              </summary>
              <fieldset className="absolute right-0 z-30 mt-2 max-h-56 w-64 max-w-[calc(100vw-2rem)] space-y-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                <legend className="sr-only">Show achievements from these classes</legend>
                {sessionOptions.map((option) => (
                  <label key={option.key} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      className="accent-violet-600"
                      checked={selectedSessionKeys.includes(option.key)}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setSelectedSessions((prev) => {
                          const keys = prev ?? selectedSessionKeys;
                          return checked ? [...new Set([...keys, option.key])] : keys.filter((k) => k !== option.key);
                        });
                      }}
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>
            </details>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 custom-scrollbar">
        {loading ? (
          <div className="grid gap-3 lg:grid-cols-2" role="status" aria-label="Loading achievements">
            <div className="space-y-2">{[0, 1, 2, 3].map((i) => <div key={i} className="h-16 animate-pulse rounded-2xl bg-white shadow-sm" />)}</div>
            <div className="hidden h-72 animate-pulse rounded-2xl bg-white shadow-sm lg:block" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}{onRetry && <button type="button" onClick={onRetry} className="ml-3 font-semibold underline">Try again</button>}</div>
        ) : achievements.length === 0 ? (
          <EmptyState Icon={Award} title="No achievements yet" hint={isParent ? "Achievements recorded for your child appear here." : "When a teacher records an achievement for you, it will appear here."} />
        ) : visible.length === 0 ? (
          <EmptyState Icon={CircleSlash} title="Nothing matches" hint="Try a different category or search." />
        ) : (
          <div className="grid items-start gap-3 lg:grid-cols-2">
            {/* List */}
            <div className="space-y-2">
              {visible.map(({ item, id }) => {
                const meta = getCategoryMeta(item?.category);
                const active = id === selectedId;
                return (
                  <button
                    key={id}
                    id={`achievement-card-${id}`}
                    type="button"
                    onClick={() => {
                      setSelectedId(id);
                      // Phones & tablets: no side panel — the tap opens the certificate itself
                      if (window.matchMedia?.('(max-width: 1023.98px)').matches) setFullscreen(true);
                    }}
                    aria-pressed={active}
                    className={`flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left shadow-sm transition ${active ? 'border-violet-300 bg-violet-50' : 'border-slate-200/80 bg-white hover:shadow-md'}`}
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white" style={{ background: meta.tint }}>
                      <meta.Icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-slate-900">{item?.title || 'Achievement'}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(item?.date)}</span>
                        <span className="rounded-full px-2 py-0.5 font-semibold text-white" style={{ background: meta.tint }}>{meta.label}</span>
                      </span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            {/* Certificate */}
            {selected && (
              <section className="hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm lg:sticky lg:top-0 lg:block" aria-label="Certificate">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-3 py-2.5">
                  <Medal className="h-5 w-5 text-violet-600" />
                  <h2 className="text-sm font-bold">Certificate</h2>
                  <div className="ml-auto flex gap-1.5">
                    <button type="button" onClick={downloadCertificate} disabled={downloading} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                      {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download
                    </button>
                    <button type="button" onClick={() => setFullscreen(true)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                      <Maximize2 className="h-3.5 w-3.5" /> View Fullscreen
                    </button>
                  </div>
                </div>
                <div className="p-3">
                  {certificateBody(false)}
                  {selected?.description && <p className="mt-2 text-xs text-slate-500">{selected.description}</p>}
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {fullscreen && selected && createPortal(
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-900/80 p-4" onClick={() => setFullscreen(false)}>
          <div className="relative w-full max-w-5xl" onClick={(e) => e.stopPropagation()}>
            <div className="absolute -top-11 right-0 flex items-center gap-2">
              <button type="button" onClick={downloadCertificate} disabled={downloading} className="inline-flex items-center gap-1 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white disabled:opacity-50">
                {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} Download
              </button>
              <button type="button" onClick={() => setFullscreen(false)} aria-label="Close" className="rounded-full bg-white/90 p-1.5 text-slate-700 hover:bg-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            {certificateBody(true)}
          </div>
        </div>,
        document.body,
      )}
    </Container>
  );
};

export default AchievementsView;
