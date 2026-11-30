import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  Bell, Search, Filter, Calendar, User, AlertCircle, Pin, Download, Share2,
  MessageCircle, Mail, Phone, Copy, File, FileText, FileSpreadsheet,
  Image as ImageIcon, Paperclip, Megaphone, Clock, ArrowRight, ArrowLeft,
  ChevronRight, ChevronLeft, LayoutGrid, List as ListIcon, Hash, Tag, Flag,
  Users, RefreshCw, Info, BookOpen, CalendarDays, Trophy, IndianRupee, Bus,
} from 'lucide-react';
import { fetchCachedJson, peekCachedJson } from '../utils/studentApiCache';
import { useStudentDashboard } from './StudentDashboardContext';
import { generateExamSchedulePdf } from '../utils/examRoutinePdf';
import ExamRoutineTable from './ExamRoutineTable';
import FormalNotice, { isFormalNotice, attachmentsForRole } from './FormalNotice';
import {
  CATEGORY_ORDER, CATEGORY_META, PRIORITY_META, DEPT_FALLBACK,
  getDisplayCategory, isNewNotice, isPinnedNotice, formatNoticeDate,
  formatNoticeTime, formatNoticeDateTime, getNoticeDisplayId, formatFileSize,
  getAttachmentMeta, getVisibleToLabel, downloadAttachment,
} from '../utils/noticeDisplay';

/* ─── Helpers ─── */
const looksLikeUserId = (value) => {
  const v = String(value || '').trim();
  if (!v) return false;
  return /^[A-Z0-9-]{6,}$/.test(v);
};

const resolveDate = (notice) => notice?.date || notice?.createdAt || notice?.updatedAt || null;
const resolveId = (notice) => notice?._id || notice?.id;

const shouldHideNoticeFromNoticeboard = (notice) => {
  const typeLabel = String(notice?.typeLabel || '').trim().toLowerCase();
  const type = String(notice?.type || '').trim().toLowerCase();
  const title = String(notice?.title || '').trim().toLowerCase();
  const message = String(notice?.message || '').trim().toLowerCase();

  if (typeLabel === 'attendance_marked') return true;
  if (type === 'class_note' || typeLabel === 'class note') return true;
  if (
    type === 'achievement' ||
    typeLabel === 'achievement' ||
    title.includes('achievement') ||
    message.includes('achievement')
  ) return true;

  return false;
};

const isExamNotice = (notice) => {
  const type = String(notice?.type || '').trim().toLowerCase();
  const entityType = String(notice?.relatedEntity?.entityType || '').trim().toLowerCase();
  return type === 'exam' || entityType === 'exam';
};

const findExamGroupForNotice = (notice, examGroups) => {
  const entityId = String(notice?.relatedEntity?.entityId || '').trim();
  if (!entityId || !Array.isArray(examGroups)) return null;
  // relatedEntity.entityId is the ExamGroup's own _id for both the
  // exam-created and routine-published notices (there's no separate
  // "first exam" id) — match that directly, falling back to the old
  // subject-id matching in case any older notice was ever stored differently.
  return (
    examGroups.find((group) => String(group?._id || '') === entityId) ||
    examGroups.find((group) => (group?.subjects || []).some((subject) => String(subject?._id || '') === entityId)) ||
    null
  );
};

const getCreator = (notice) => {
  const rawName = notice?.createdByName || '';
  const safeName = rawName && !looksLikeUserId(rawName) ? rawName : '';
  if (notice?.createdByType === 'admin') return safeName ? `Admin · ${safeName}` : 'Admin';
  if (notice?.createdByType === 'teacher') return safeName ? `Teacher · ${safeName}` : 'Teacher';
  if (safeName) return safeName;
  return DEPT_FALLBACK[getDisplayCategory(notice)] || 'School Administration';
};

const getFileIcon = (kind) => {
  if (kind === 'image') return ImageIcon;
  if (kind === 'sheet') return FileSpreadsheet;
  if (kind === 'pdf' || kind === 'doc') return FileText;
  return File;
};

const NOTICE_PAGE_SIZE = 6;

// Notice-board look: tabs, icon tiles and category pills
const NB_TABS = [
  { key: 'all', label: 'All Notices', icon: LayoutGrid },
  { key: 'academic', label: 'Academic', icon: BookOpen },
  { key: 'exam', label: 'Exams', icon: FileText },
  { key: 'events', label: 'Events', icon: Calendar },
  { key: 'general', label: 'General', icon: Info },
];
const NB_STYLE = {
  academic:  { label: 'Academic',  icon: BookOpen,      tile: 'bg-sky-100 text-sky-600',         pill: 'bg-sky-100 text-sky-700',         solid: 'bg-sky-500' },
  exam:      { label: 'Exams',     icon: CalendarDays,  tile: 'bg-rose-100 text-rose-500',       pill: 'bg-rose-100 text-rose-600',       solid: 'bg-rose-500' },
  events:    { label: 'Events',    icon: Trophy,        tile: 'bg-emerald-100 text-emerald-600', pill: 'bg-emerald-100 text-emerald-700', solid: 'bg-emerald-500' },
  fee:       { label: 'Fee',       icon: IndianRupee,   tile: 'bg-violet-100 text-violet-600',   pill: 'bg-violet-100 text-violet-700',   solid: 'bg-violet-500' },
  transport: { label: 'Transport', icon: Bus,           tile: 'bg-amber-100 text-amber-600',     pill: 'bg-amber-100 text-amber-700',     solid: 'bg-amber-500' },
  general:   { label: 'General',   icon: Info,          tile: 'bg-slate-100 text-slate-600',     pill: 'bg-slate-100 text-slate-700',     solid: 'bg-slate-500' },
};
const nbStyle = (key) => NB_STYLE[key] || NB_STYLE.general;
// Pinned cards cycle soft pink / lavender / amber like the design
const PINNED_CARD_TONES = [
  'from-white to-rose-50 border-rose-200',
  'from-white to-violet-50 border-violet-200',
  'from-white to-amber-50 border-amber-300',
];

/* ─── Skeleton ─── */
const SkeletonCard = () => (
  <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden animate-pulse">
    <div className="flex items-center gap-4 p-5">
      <div className="w-10 h-10 bg-gray-200 rounded-xl shrink-0" />
      <div className="flex-1 space-y-2">
        <div className="h-3 w-16 bg-gray-200 rounded" />
        <div className="h-4 w-2/3 bg-gray-200 rounded-lg" />
        <div className="h-3 w-full bg-gray-100 rounded-lg" />
      </div>
    </div>
  </div>
);

/* ─── Notice detail (inline) ─── */
const NoticeDetailsView = ({
  notice, onBack, examGroup, onDownloadRoutine, downloadingRoutine, onViewExams,
  onPrev, onNext, hasPrev, hasNext, pdfHeader, onGiveFeedback,
}) => {
  if (!notice) return null;
  const displayCategory = getDisplayCategory(notice);
  const meta = CATEGORY_META[displayCategory];
  const Icon = meta.icon;
  const priorityMeta = PRIORITY_META[notice.priority || 'medium'];
  const pinned = isPinnedNotice(notice);
  const fresh = isNewNotice(notice);
  const creator = getCreator(notice);
  const displayDate = resolveDate(notice);
  const subjectLabel = notice.subjectName || notice.subject || '';
  // Only the student copy of role-specific attachments (e.g. the Student PDF).
  const attachments = attachmentsForRole(Array.isArray(notice.attachments) ? notice.attachments : [], 'student');
  const showExamRoutine = isExamNotice(notice);
  // An exam notice fired the moment the exam is scheduled (before any subject
  // is added) never has a routine table or PDF yet — only the one posted when
  // the admin actually publishes the routine does. Don't imply there's a
  // table to view when there isn't one.
  const hasExamRoutineData = Array.isArray(notice.examRoutine) && notice.examRoutine.length > 0;

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-semibold text-slate-500 hover:text-slate-700 transition"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to notices
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main column */}
        <div className="lg:col-span-2 space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex items-start justify-between mb-3">
              <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wide uppercase ${meta.badge}`}>
                {meta.label}
              </span>
              {pinned && (
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-600 text-white px-2.5 py-1 text-[11px] font-bold">
                  <Pin className="h-3 w-3" />
                  PINNED
                </span>
              )}
            </div>

            <div className="flex items-start justify-between gap-4">
              <div className="flex-1 min-w-0">
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug">{notice.title || 'Untitled Notice'}</h1>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-400">
                  <span className="flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5" />
                    {formatNoticeDate(displayDate)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    {formatNoticeTime(displayDate)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" />
                    <span className="text-slate-600 font-medium">{creator}</span>
                  </span>
                  {fresh && (
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}>New</span>
                  )}
                </div>
              </div>

              <div className={`hidden sm:flex w-20 h-20 rounded-2xl items-center justify-center shrink-0 ${meta.iconBg}`}>
                <Icon className={`h-10 w-10 ${meta.iconColor}`} />
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
              <Info className="h-4 w-4 text-indigo-500" />
              <h2 className="text-sm font-semibold text-slate-900">Notice Details</h2>
            </div>
            <div className="px-5 py-5 space-y-4">
              {showExamRoutine && hasExamRoutineData && pdfHeader?.schoolName && (
                <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                  {pdfHeader.logoUrl && (
                    <img src={pdfHeader.logoUrl} alt="" className="h-12 w-12 object-contain shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-800 truncate">{pdfHeader.schoolName}</p>
                    {pdfHeader.schoolAddressLine && <p className="text-xs text-slate-400 truncate">{pdfHeader.schoolAddressLine}</p>}
                  </div>
                </div>
              )}
              {showExamRoutine && hasExamRoutineData && (
                <p className="text-base font-bold text-slate-900">{notice.title}</p>
              )}
              {showExamRoutine && (
                hasExamRoutineData ? (
                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
                    <div className="mb-2 flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-indigo-600" />
                      <p className="text-sm font-semibold text-indigo-900">Exam Routine</p>
                    </div>
                    <p className="mb-3 text-xs text-indigo-700/80">
                      {examGroup
                        ? 'Download the full exam routine below, or see all your exams on the Exams page.'
                        : 'View the full exam schedule on the Exams page.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {examGroup && (
                        <button
                          type="button"
                          onClick={onDownloadRoutine}
                          disabled={downloadingRoutine}
                          className="inline-flex items-center gap-1.5 rounded-full bg-linear-to-r from-indigo-500 to-purple-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <Download className="h-3.5 w-3.5" />
                          {downloadingRoutine ? 'Preparing…' : 'Download Routine PDF'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onViewExams}
                        className="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                      >
                        See Details <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-4">
                    <div className="mb-1 flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-amber-600" />
                      <p className="text-sm font-semibold text-amber-900">Routine Not Published Yet</p>
                    </div>
                    <p className="text-xs text-amber-700/80">
                      The subject-wise exam routine hasn&apos;t been published yet — check back here once it is, or keep an eye on the Exams page.
                    </p>
                  </div>
                )
              )}

              {isFormalNotice(notice) ? (
                <>
                  <FormalNotice document={notice.document} viewerRole="student" />
                  {String(notice.typeLabel || '').startsWith('exam_notice') && onViewExams && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={onViewExams}
                        className="inline-flex items-center gap-1.5 rounded-full bg-linear-to-r from-indigo-500 to-purple-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90"
                      >
                        View My Exams <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  {notice.typeLabel === 'feedback_window' && onGiveFeedback && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={onGiveFeedback}
                        className="inline-flex items-center gap-1.5 rounded-full bg-linear-to-r from-indigo-500 to-purple-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90"
                      >
                        Give Feedback <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">{notice.message || 'No details available.'}</p>
              )}
              {subjectLabel ? <p className="text-xs text-slate-400">Subject: {subjectLabel}</p> : null}
              <ExamRoutineTable rows={notice.examRoutine} />
            </div>

            <div className="flex items-center justify-center gap-2 px-5 py-4 border-t border-slate-100">
              <button
                type="button"
                disabled={!hasPrev}
                onClick={onPrev}
                title="Previous notice"
                className="p-2.5 rounded-full bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!hasNext}
                onClick={onNext}
                title="Next notice"
                className="p-2.5 rounded-full bg-slate-100 text-slate-400 hover:bg-slate-200 hover:text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex items-center gap-2 mb-4">
              <Hash className="h-4 w-4 text-indigo-500" />
              <h2 className="text-sm font-semibold text-slate-900">Notice Information</h2>
            </div>
            <div className="space-y-4">
              <InfoRow icon={Hash} label="Notice ID" value={getNoticeDisplayId(notice)} />
              <InfoRow icon={Tag} label="Category">
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badge}`}>
                  {meta.label}
                </span>
              </InfoRow>
              <InfoRow icon={Flag} label="Priority">
                <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${priorityMeta.badge}`}>
                  {priorityMeta.label}
                </span>
              </InfoRow>
              <InfoRow icon={Users} label="Visible To" value={getVisibleToLabel(notice)} />
              <InfoRow icon={Calendar} label="Published On" value={formatNoticeDateTime(displayDate)} />
              <InfoRow icon={RefreshCw} label="Last Updated" value={formatNoticeDateTime(notice.updatedAt || displayDate)} />
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white shadow-sm p-5">
            <div className="flex items-center gap-2 mb-4">
              <Paperclip className="h-4 w-4 text-indigo-500" />
              <h2 className="text-sm font-semibold text-slate-900">Attachments ({attachments.length})</h2>
            </div>
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-4">No attachment is added</p>
            ) : (
              <div className="space-y-2">
                {attachments.map((att, idx) => {
                  const fileMeta = getAttachmentMeta(att);
                  const FileIcon = getFileIcon(fileMeta.kind);
                  return (
                    <button
                      type="button"
                      key={`${att?.url || idx}`}
                      onClick={() => downloadAttachment(att)}
                      className="flex w-full items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2.5 hover:bg-slate-100 transition text-left"
                    >
                      <span className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${fileMeta.color}`}>
                        <FileIcon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-slate-700 truncate">{att?.name || `Attachment ${idx + 1}`}</p>
                        <p className="text-[11px] text-slate-400">{fileMeta.label}{att?.size ? ` · ${formatFileSize(att.size)}` : ''}</p>
                      </span>
                      <Download className="h-4 w-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

const InfoRow = (props) => {
  const { icon, label, value, children } = props;
  const Icon = icon;
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="h-3.5 w-3.5 text-slate-300 mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">{label}</p>
        {children || <p className="text-sm text-slate-700 mt-0.5">{value || '—'}</p>}
      </div>
    </div>
  );
};

/* ─── Main ─── */
const NoticeBoard = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { profile } = useStudentDashboard();
  const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000')
    .replace(/\/$/, '')
    .replace(/\/api$/, '');
  const NOTICEBOARD_NOTICES_ENDPOINT = `${API_BASE}/api/notifications/user?kind=notice`;
  const NOTICEBOARD_CLASS_TEACHER_ENDPOINT = `${API_BASE}/api/student/auth/class-teacher`;
  const NOTICEBOARD_EXAM_GROUPS_ENDPOINT = `${API_BASE}/api/exam/groups/student-schedule`;
  const NOTICEBOARD_NOTICES_CACHE_TTL_MS = 2 * 60 * 1000;
  const NOTICEBOARD_CLASS_TEACHER_CACHE_TTL_MS = 5 * 60 * 1000;
  const NOTICEBOARD_EXAM_GROUPS_CACHE_TTL_MS = 2 * 60 * 1000;

  const [searchQuery, setSearchQuery] = useState('');
  const [showSearchBar, setShowSearchBar] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef(null);
  useEffect(() => {
    if (!filterOpen) return undefined;
    const onDown = (e) => { if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setFilterOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [filterOpen]);
  const [activeCategory, setActiveCategory] = useState('all');
  const [sortBy, setSortBy] = useState('newest');
  const [showAllPinned, setShowAllPinned] = useState(false);
  const [listLayout, setListLayout] = useState('list');
  const [currentPage, setCurrentPage] = useState(1);
  const [notices, setNotices] = useState(() => {
    const cached = peekCachedJson(`${API_BASE}/api/notifications/user?kind=notice`)?.data;
    return Array.isArray(cached) ? cached.filter((notice) => !shouldHideNoticeFromNoticeboard(notice)) : [];
  });
  const [loading, setLoading] = useState(() => !Array.isArray(peekCachedJson(`${API_BASE}/api/notifications/user?kind=notice`)?.data));
  const [error, setError] = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [classTeacher, setClassTeacher] = useState(null);
  const [teacherLoading, setTeacherLoading] = useState(false);
  const [selectedNoticeId, setSelectedNoticeId] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [examGroups, setExamGroups] = useState(() => {
    const cached = peekCachedJson(`${API_BASE}/api/exam/groups/student-schedule`)?.data;
    return Array.isArray(cached) ? cached : [];
  });
  const [downloadingExamId, setDownloadingExamId] = useState('');

  const loadNoticeBoardData = useCallback(async ({ forceRefresh = false } = {}) => {
      try {
        const saved = peekCachedJson(NOTICEBOARD_NOTICES_ENDPOINT);
        if (forceRefresh) setRefreshing(true);
        else if (!saved) setLoading(true);
        // a stale saved copy is shown instantly, then replaced with fresh data
        const refreshStale = forceRefresh || Boolean(saved?.stale);
        setError(null);
        const token = localStorage.getItem('token');
        const userType = localStorage.getItem('userType');
        if (!token || userType !== 'Student') {
          setNotices([]);
          setClassTeacher(null);
          return;
        }

        const { data } = await fetchCachedJson(NOTICEBOARD_NOTICES_ENDPOINT, {
          ttlMs: NOTICEBOARD_NOTICES_CACHE_TTL_MS,
          forceRefresh: refreshStale,
          fetchOptions: {
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          },
        });
        const incomingNotices = Array.isArray(data) ? data : [];
        setNotices(incomingNotices.filter((notice) => !shouldHideNoticeFromNoticeboard(notice)));
        setLastUpdated(new Date());

        setTeacherLoading(true);
        const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
        const needsExams = incomingNotices.some((notice) => isExamNotice(notice));
        const [teacherRes, examRes] = await Promise.all([
          fetchCachedJson(NOTICEBOARD_CLASS_TEACHER_ENDPOINT, {
            ttlMs: NOTICEBOARD_CLASS_TEACHER_CACHE_TTL_MS, forceRefresh, fetchOptions: { headers },
          }).catch(() => ({ data: null })),
          needsExams
            ? fetchCachedJson(NOTICEBOARD_EXAM_GROUPS_ENDPOINT, {
              ttlMs: NOTICEBOARD_EXAM_GROUPS_CACHE_TTL_MS, forceRefresh, fetchOptions: { headers },
            }).catch(() => ({ data: [] }))
            : Promise.resolve({ data: [] }),
        ]);
        setClassTeacher(teacherRes?.data?.teacher || null);
        setExamGroups(Array.isArray(examRes?.data) ? examRes.data : []);
      } catch (err) {
        console.error('Failed to fetch notices:', err);
        setError(err.message);
      } finally {
        setLoading(false);
        setTeacherLoading(false);
        setRefreshing(false);
      }
  }, [
    NOTICEBOARD_CLASS_TEACHER_CACHE_TTL_MS,
    NOTICEBOARD_CLASS_TEACHER_ENDPOINT,
    NOTICEBOARD_EXAM_GROUPS_CACHE_TTL_MS,
    NOTICEBOARD_EXAM_GROUPS_ENDPOINT,
    NOTICEBOARD_NOTICES_CACHE_TTL_MS,
    NOTICEBOARD_NOTICES_ENDPOINT,
  ]);

  useEffect(() => {
    loadNoticeBoardData({ forceRefresh: false });
  }, [loadNoticeBoardData]);

  // Deep link support
  useEffect(() => {
    const noticeIdParam = searchParams.get('notice');
    if (!noticeIdParam || !notices.length) return;
    if (notices.some((n) => String(resolveId(n)) === String(noticeIdParam))) {
      setSelectedNoticeId(noticeIdParam);
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('notice');
      return next;
    }, { replace: true });
  }, [notices, searchParams, setSearchParams]);

  const searchedNotices = useMemo(() => {
    if (!searchQuery.trim()) return notices;
    const q = searchQuery.toLowerCase();
    return notices.filter((notice) =>
      (notice.title || '').toLowerCase().includes(q) ||
      (notice.message || '').toLowerCase().includes(q) ||
      getCreator(notice).toLowerCase().includes(q)
    );
  }, [notices, searchQuery]);

  const noticesWithMeta = useMemo(
    () => searchedNotices.map((n) => ({ ...n, _displayCategory: getDisplayCategory(n) })),
    [searchedNotices]
  );

  const categoryCounts = useMemo(() => {
    const counts = { all: noticesWithMeta.length };
    CATEGORY_ORDER.slice(1).forEach((key) => { counts[key] = 0; });
    noticesWithMeta.forEach((n) => { counts[n._displayCategory] = (counts[n._displayCategory] || 0) + 1; });
    return counts;
  }, [noticesWithMeta]);

  const categoryFilteredNotices = useMemo(() => {
    if (activeCategory === 'all') return noticesWithMeta;
    return noticesWithMeta.filter((n) => n._displayCategory === activeCategory);
  }, [noticesWithMeta, activeCategory]);

  const sortedNotices = useMemo(() => {
    const arr = [...categoryFilteredNotices];
    if (sortBy === 'oldest') {
      arr.sort((a, b) => new Date(resolveDate(a) || 0) - new Date(resolveDate(b) || 0));
    } else if (sortBy === 'priority') {
      const rank = { high: 0, medium: 1, low: 2 };
      arr.sort((a, b) => (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1) || new Date(resolveDate(b) || 0) - new Date(resolveDate(a) || 0));
    } else {
      arr.sort((a, b) => new Date(resolveDate(b) || 0) - new Date(resolveDate(a) || 0));
    }
    return arr;
  }, [categoryFilteredNotices, sortBy]);

  const pinnedNotices = useMemo(() => {
    const pinned = [...noticesWithMeta]
      .filter((n) => isPinnedNotice(n))
      .sort((a, b) => new Date(resolveDate(b) || 0) - new Date(resolveDate(a) || 0));
    return pinned.slice(0, showAllPinned ? 6 : 3);
  }, [noticesWithMeta, showAllPinned]);

  const totalPages = Math.max(1, Math.ceil(sortedNotices.length / NOTICE_PAGE_SIZE));

  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory, sortBy, searchQuery]);

  // The notice list can shrink after a refetch (expired/hidden notices dropped),
  // which can leave `currentPage` pointing past the new last page — clamp it
  // back instead of silently rendering an empty page.
  useEffect(() => {
    setCurrentPage((page) => Math.min(page, totalPages));
  }, [totalPages]);

  const paginatedNotices = useMemo(() => {
    const start = (currentPage - 1) * NOTICE_PAGE_SIZE;
    return sortedNotices.slice(start, start + NOTICE_PAGE_SIZE);
  }, [sortedNotices, currentPage]);

  const allSortedByDate = useMemo(
    () => [...noticesWithMeta].sort((a, b) => new Date(resolveDate(a) || 0) - new Date(resolveDate(b) || 0)),
    [noticesWithMeta]
  );
  const selectedIndex = allSortedByDate.findIndex((n) => String(resolveId(n)) === String(selectedNoticeId));
  const selectedNotice = selectedIndex >= 0 ? allSortedByDate[selectedIndex] : null;
  const prevNotice = selectedIndex > 0 ? allSortedByDate[selectedIndex - 1] : null;
  const nextNotice = selectedIndex >= 0 && selectedIndex < allSortedByDate.length - 1 ? allSortedByDate[selectedIndex + 1] : null;

  const pdfHeader = useMemo(() => ({
    schoolName: String(profile?.schoolName || '').trim(),
    schoolAddressLine: String(profile?.schoolAddress || '').trim(),
    logoUrl: String(profile?.schoolLogo || '').trim(),
    principalName: String(profile?.principalName || '').trim(),
  }), [profile?.schoolAddress, profile?.schoolLogo, profile?.schoolName, profile?.principalName]);

  const matchedExamGroup = selectedNotice && isExamNotice(selectedNotice)
    ? findExamGroupForNotice(selectedNotice, examGroups)
    : null;

  const handleDownloadRoutine = async () => {
    if (!matchedExamGroup?._id) return;
    setDownloadingExamId(String(matchedExamGroup._id));
    try {
      await generateExamSchedulePdf(matchedExamGroup, pdfHeader);
      toast.success('Exam routine downloaded');
    } catch (err) {
      toast.error(err.message || 'Failed to download exam routine');
    } finally {
      setDownloadingExamId('');
    }
  };

  const handleShare = (channel, notice) => {
    const boardUrl = `${window.location.origin}/student/noticeboard`;
    const shareText = `${notice.title}\n\n${notice.message}\n\n${boardUrl}`;
    if (channel === 'whatsapp') {
      window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener,noreferrer');
    } else if (channel === 'email') {
      window.location.href = `mailto:?subject=${encodeURIComponent(notice.title)}&body=${encodeURIComponent(shareText)}`;
    } else if (channel === 'sms') {
      window.location.href = `sms:?body=${encodeURIComponent(shareText)}`;
    } else if (channel === 'copy') {
      navigator.clipboard?.writeText(boardUrl)
        .then(() => toast.success('Notice board link copied'))
        .catch(() => toast.error('Unable to copy link'));
    }
  };

  // ─── NEW UI ──────────────────────────────────────────────────────────────

  return (
    <main className="m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-[#f8f9fd] text-slate-900 shadow-sm sm:rounded-3xl">
      <div className="min-h-0 w-full flex-1 overflow-y-auto overscroll-contain p-4 custom-scrollbar sm:px-5">
        {selectedNotice ? (
          <NoticeDetailsView
            notice={selectedNotice}
            onBack={() => setSelectedNoticeId(null)}
            examGroup={matchedExamGroup}
            onDownloadRoutine={handleDownloadRoutine}
            downloadingRoutine={downloadingExamId === String(matchedExamGroup?._id || '')}
            onViewExams={() => navigate('/student/exams')}
            onGiveFeedback={() => navigate('/student/teacherfeedback')}
            onPrev={() => prevNotice && setSelectedNoticeId(resolveId(prevNotice))}
            onNext={() => nextNotice && setSelectedNoticeId(resolveId(nextNotice))}
            hasPrev={Boolean(prevNotice)}
            hasNext={Boolean(nextNotice)}
            pdfHeader={pdfHeader}
            onShare={handleShare}
          />
        ) : (
          <div className="space-y-4">
            {/* ─── Header ─── */}
            <div className="flex flex-wrap items-center gap-3">
              <Megaphone className="h-7 w-7 shrink-0 -rotate-12 fill-violet-500 text-violet-600" />
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl">Notice Board</h1>
                <p className="text-xs text-slate-500">Stay updated with the latest announcements, important notices, events and more.</p>
              </div>
              <div ref={filterRef} className="relative">
                <button
                  type="button"
                  onClick={() => setFilterOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={filterOpen}
                  aria-label="Filter notices"
                  title="Filter"
                  className={`relative grid h-9 w-9 place-items-center rounded-full border shadow-sm transition ${filterOpen || activeCategory !== 'all' ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}
                >
                  <Filter className="h-4 w-4" />
                  {activeCategory !== 'all' && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-violet-600" />}
                </button>
                {filterOpen && (
                  <div role="menu" aria-label="Notice categories" className="absolute right-0 top-full z-30 mt-2 w-48 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                    {NB_TABS.map(({ key, label, icon: TabIcon }) => {
                      const isActive = activeCategory === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          role="menuitemradio"
                          aria-checked={isActive}
                          onClick={() => { setActiveCategory(key); setFilterOpen(false); }}
                          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${isActive ? 'bg-violet-700 text-white' : 'text-slate-700 hover:bg-violet-50'}`}
                        >
                          <TabIcon className="h-3.5 w-3.5" />
                          <span className="flex-1">{label}</span>
                          <span className={`rounded-full px-1.5 text-[10px] ${isActive ? 'bg-white/25' : 'bg-slate-100 text-slate-500'}`}>{categoryCounts[key] || 0}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => loadNoticeBoardData({ forceRefresh: true })}
                disabled={refreshing || loading}
                aria-label="Refresh notices"
                title="Refresh"
                className="grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600">
                <AlertCircle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}

            {loading ? (
              <div className="space-y-3">
                <SkeletonCard /><SkeletonCard /><SkeletonCard />
              </div>
            ) : (
              <>
                {/* ─── Pinned Notices ─── */}
                {pinnedNotices.length > 0 && (
                  <section className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <Pin className="h-5 w-5 rotate-45 fill-red-500 text-red-500" />
                      <h2 className="text-sm font-bold text-slate-900 sm:text-base">Pinned Notices</h2>
                      <span className="animate-pulse rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white">Important</span>
                      <span className="ml-auto hidden text-xs font-medium text-violet-700 md:inline">These are important notices. Don&apos;t miss them!</span>
                      {noticesWithMeta.filter((n) => isPinnedNotice(n)).length > 3 && (
                        <button type="button" onClick={() => setShowAllPinned(!showAllPinned)} className="text-xs font-semibold text-violet-700 hover:underline md:ml-3">
                          {showAllPinned ? 'Show less' : 'View all'}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {pinnedNotices.map((notice, i) => {
                        const st = nbStyle(notice._displayCategory);
                        const Icon = st.icon;
                        const card = PINNED_CARD_TONES[i % PINNED_CARD_TONES.length];
                        return (
                          <div
                            key={resolveId(notice)}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedNoticeId(resolveId(notice))}
                            onKeyDown={(e) => { if (e.key === 'Enter') setSelectedNoticeId(resolveId(notice)); }}
                            className={`relative cursor-pointer rounded-2xl border bg-linear-to-br px-3.5 pb-3.5 pt-7 shadow-sm transition hover:shadow-md ${card}`}
                          >
                            <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-red-500 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                              <Pin className="h-2.5 w-2.5 fill-white" /> Pinned
                            </span>
                            <div className="flex items-center gap-3">
                              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${st.solid}`}>
                                <Icon className="h-4.5 w-4.5" />
                              </span>
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <h3 className="line-clamp-2 min-w-0 flex-1 text-[13px] font-bold leading-snug text-slate-900">{notice.title}</h3>
                                <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* ─── All Notices ─── */}
                <section className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <FileText className="h-5 w-5 text-slate-500" />
                    <h2 className="text-sm font-bold text-slate-900 sm:text-base">{activeCategory === 'all' ? 'All Notices' : (NB_TABS.find((t) => t.key === activeCategory)?.label || 'Notices')}</h2>
                    <span className="text-xs text-slate-400">({sortedNotices.length})</span>
                    <label className="ml-auto flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 shadow-sm">
                      <span className="text-slate-500">Sort by:</span>
                      <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} className="bg-transparent font-medium focus:outline-none">
                        <option value="newest">Latest</option>
                        <option value="oldest">Oldest</option>
                        <option value="priority">Priority</option>
                      </select>
                    </label>
                  </div>

                  {sortedNotices.length === 0 ? (
                    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-white py-14">
                      <Bell className="h-7 w-7 text-violet-200" />
                      <p className="text-sm font-medium text-slate-500">No notices found</p>
                      <p className="text-xs text-slate-400">Try adjusting your search or filter.</p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {paginatedNotices.map((notice) => {
                        const st = nbStyle(notice._displayCategory);
                        const Icon = st.icon;
                        return (
                          <div
                            key={resolveId(notice)}
                            role="button"
                            tabIndex={0}
                            onClick={() => setSelectedNoticeId(resolveId(notice))}
                            onKeyDown={(e) => { if (e.key === 'Enter') setSelectedNoticeId(resolveId(notice)); }}
                            className="flex cursor-pointer items-center gap-3 rounded-2xl border border-slate-200/80 bg-white px-3 py-3 shadow-sm transition hover:shadow-md sm:gap-4 sm:px-4"
                          >
                            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${st.solid}`}>
                              <Icon className="h-4.5 w-4.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="min-w-0 truncate text-[13px] font-bold text-slate-900 sm:text-sm">{notice.title || 'Untitled Notice'}</p>
                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white ${st.solid}`}>{st.label}</span>
                              </div>
                              <p className="mt-1 flex items-center gap-1 text-xs text-slate-500 md:hidden">
                                <Calendar className="h-3.5 w-3.5" />{formatNoticeDate(resolveDate(notice))}
                              </p>
                            </div>
                            <span className="hidden shrink-0 items-center gap-1.5 text-xs text-slate-600 md:flex">
                              <Calendar className="h-4 w-4 text-slate-500" />{formatNoticeDate(resolveDate(notice))}
                            </span>
                            <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {totalPages > 1 && (
                    <div className="flex items-center justify-center gap-1.5 pt-1">
                      <button type="button" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} aria-label="Previous page"
                        className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-40">
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                        <button key={page} type="button" onClick={() => setCurrentPage(page)}
                          className={`h-9 min-w-9 rounded-lg text-sm font-semibold transition ${page === currentPage ? 'bg-violet-700 text-white shadow-sm' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                          {page}
                        </button>
                      ))}
                      <button type="button" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} aria-label="Next page"
                        className="rounded-lg border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 disabled:opacity-40">
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </div>
    </main>
  );
};

export default NoticeBoard;