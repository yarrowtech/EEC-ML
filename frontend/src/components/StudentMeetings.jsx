import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle, BookOpen, CalendarDays, Check, CheckCircle2, ExternalLink,
  GraduationCap, List, MapPin, User, Users, Video, XCircle, Filter, RefreshCw,
} from 'lucide-react';
import { subscribeSocketEvent } from '../hooks/useCommunityWallUnread';
import { fetchCachedJson, peekCachedJson } from '../utils/studentApiCache';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
const MEETINGS_URL = `${API_BASE}/api/meeting/student/my-meetings`;
const MEETINGS_TTL_MS = 2 * 60 * 1000;

const statusOf = (meeting) => String(meeting?.status || 'scheduled').toLowerCase();

// Status → pill + card tint (violet = scheduled, green = confirmed/completed, red = cancelled)
const STATUS_META = {
  scheduled: { label: 'Scheduled', pill: 'bg-violet-600', card: 'border-violet-200 bg-white', tile: 'bg-violet-600 text-white', icon: CalendarDays },
  confirmed: { label: 'Confirmed', pill: 'bg-emerald-600', card: 'border-emerald-200 bg-emerald-50/30', tile: 'bg-emerald-600 text-white', icon: Check },
  completed: { label: 'Completed', pill: 'bg-slate-500', card: 'border-slate-200 bg-white', tile: 'bg-slate-500 text-white', icon: CheckCircle2 },
  cancelled: { label: 'Cancelled', pill: 'bg-red-500', card: 'border-red-200 bg-red-50/30', tile: 'bg-red-500 text-white', icon: XCircle },
};
const metaFor = (meeting) => STATUS_META[statusOf(meeting)] || STATUS_META.scheduled;

// Icon from the meeting's subject
const iconFor = (meeting) => {
  const text = `${meeting.title || ''} ${meeting.topic || ''}`.toLowerCase();
  if (/academic|monitor|progress|exam|result/.test(text)) return GraduationCap;
  if (/discussion|subject|study|lesson/.test(text)) return BookOpen;
  return Users;
};

const formatDate = (value) => {
  if (!value) return 'Date TBA';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'Date TBA' : d.toLocaleDateString();
};

const TABS = [
  { key: 'upcoming', label: 'Upcoming Meetings', icon: CalendarDays },
  { key: 'completed', label: 'Completed Meetings', icon: CheckCircle2 },
  { key: 'all', label: 'All Meetings', icon: List },
];

const StudentMeetings = () => {
  // Saved copy (fresh or stale) paints instantly; a fresh copy replaces it
  const [meetings, setMeetings] = useState(() => {
    const cached = peekCachedJson(MEETINGS_URL)?.data;
    return Array.isArray(cached) ? cached : [];
  });
  const [loading, setLoading] = useState(() => !Array.isArray(peekCachedJson(MEETINGS_URL)?.data));
  const [error, setError] = useState('');
  const [tab, setTab] = useState('upcoming');
  const [filterOpen, setFilterOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const filterRef = useRef(null);

  useEffect(() => {
    if (!filterOpen) return undefined;
    const onDown = (e) => { if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setFilterOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey); };
  }, [filterOpen]);

  const loadMeetings = useCallback(async ({ manual = false, force = false } = {}) => {
      if (manual) setRefreshing(true);
      try {
        const saved = peekCachedJson(MEETINGS_URL);
        const { data: payload } = await fetchCachedJson(MEETINGS_URL, {
          ttlMs: MEETINGS_TTL_MS,
          // manual refresh / teacher change / stale copy → always ask the server
          forceRefresh: manual || force || Boolean(saved?.stale),
          fetchOptions: { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } },
        });
        setError('');
        setMeetings(Array.isArray(payload) ? payload : []);
      } catch (err) {
        setError(err.message || 'Unable to load meetings');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
  }, []);

  useEffect(() => {
    loadMeetings();
    // Reload when the teacher edits/deletes a meeting, and when the tab comes back into view.
    const unsubscribe = subscribeSocketEvent('meeting:changed', () => loadMeetings({ force: true }));
    const onVisible = () => { if (document.visibilityState === 'visible') loadMeetings(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadMeetings]);

  const sorted = useMemo(
    () => [...meetings].sort((a, b) => new Date(b.meetingDate || 0) - new Date(a.meetingDate || 0)),
    [meetings]
  );
  const upcoming = sorted.filter((m) => !['cancelled', 'completed'].includes(statusOf(m)));
  const completed = sorted.filter((m) => statusOf(m) === 'completed');
  const lists = { upcoming, completed, all: sorted };
  const visible = lists[tab] || [];

  return (
    <main className="m-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-[#f8f9fd] p-4 text-slate-900 shadow-sm sm:rounded-3xl sm:px-5">
      {/* Header */}
      <div className="mb-4 flex shrink-0 items-start gap-3">
        <CalendarDays className="mt-0.5 h-8 w-8 shrink-0 text-violet-600" strokeWidth={1.8} />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">School Meetings</h1>
          <p className="text-sm font-semibold text-slate-800">{TABS.find((t) => t.key === tab)?.label} ({lists[tab].length})</p>
          <p className="text-xs text-slate-500">View meetings teachers have scheduled about your learning.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div ref={filterRef} className="relative">
            <button
              type="button"
              onClick={() => setFilterOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={filterOpen}
              aria-label="Filter meetings"
              title="Filter"
              className={`grid h-9 w-9 place-items-center rounded-full border shadow-sm transition ${filterOpen ? 'border-violet-300 bg-violet-50 text-violet-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
            >
              <Filter className="h-4 w-4" />
            </button>
            {filterOpen && (
              <div role="menu" aria-label="Meetings filter" className="absolute right-0 top-full z-30 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl">
                {TABS.map(({ key, label, icon: Icon }) => {
                  const active = tab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => { setTab(key); setFilterOpen(false); }}
                      className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-semibold transition ${active ? 'bg-violet-700 text-white' : 'text-slate-700 hover:bg-violet-50'}`}
                    >
                      <Icon className="h-4 w-4" />
                      <span className="flex-1">{label}</span>
                      <span className={`rounded-full px-1.5 text-[10px] ${active ? 'bg-white/25' : 'bg-slate-100 text-slate-500'}`}>{lists[key].length}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => loadMeetings({ manual: true })}
            disabled={refreshing || loading}
            aria-label="Refresh meetings"
            title="Refresh"
            className="grid h-9 w-9 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 custom-scrollbar" role="region" aria-label="Meetings" tabIndex={0}>
        {error && <div className="mb-3 flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="h-5 w-5" />{error}</div>}
        {loading ? (
          <div className="space-y-2.5" role="status" aria-label="Loading meetings">
            {[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-2xl bg-white shadow-sm" />)}
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
            {tab === 'completed' ? 'No completed meetings yet.' : tab === 'all' ? 'No meetings yet.' : 'No upcoming meetings.'}
          </div>
        ) : (
          <div className="space-y-2.5">
            {visible.map((meeting) => {
              const meta = metaFor(meeting);
              const StatusIcon = meta.icon;
              const TileIcon = iconFor(meeting);
              const isVideo = meeting.meetingType === 'Video Call';
              return (
                <article key={meeting._id} className={`rounded-2xl border shadow-sm ${meta.card}`}>
                  <div className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:p-4">
                    {/* Left: what + who + topic */}
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${meta.tile}`}>
                        <TileIcon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 space-y-1">
                        <p className="truncate text-sm font-bold text-slate-900 sm:text-base">{meeting.title || 'Parent-Teacher Meeting'}</p>
                        <p className="flex items-center gap-1.5 text-xs text-slate-600"><User className="h-3.5 w-3.5" /> With {meeting.teacherId?.name || 'Teacher'}</p>
                        {meeting.topic && (
                          <p className="flex flex-wrap items-center gap-1.5 text-xs text-slate-700">
                            <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-700">Topic:</span>
                            {meeting.topic}
                          </p>
                        )}
                      </div>
                    </div>

                    <span className="hidden h-16 w-px shrink-0 bg-slate-200 sm:block" aria-hidden="true" />

                    {/* Right: status + when + where */}
                    <div className="min-w-0 space-y-1 sm:w-64">
                      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white ${meta.pill}`}>
                        <StatusIcon className="h-3.5 w-3.5" /> {meta.label}
                      </span>
                      <p className="flex items-center gap-1.5 text-xs text-slate-700">
                        <CalendarDays className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                        {formatDate(meeting.meetingDate)} · {meeting.meetingTime || 'Time TBA'}
                      </p>
                      <p className="flex items-start gap-1.5 text-xs text-slate-700">
                        {isVideo ? <Video className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" /> : <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />}
                        <span>{meeting.meetingType || 'In Person'}{meeting.location ? ` · ${meeting.location}` : ''}</span>
                      </p>
                    </div>

                  </div>

                  {isVideo && meeting.meetingLink && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-4 py-2.5">
                      {(
                        <a href={meeting.meetingLink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-violet-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-800">
                          Join meeting <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </main>
  );
};

export default StudentMeetings;
