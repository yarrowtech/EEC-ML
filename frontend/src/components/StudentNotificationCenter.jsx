import React, { useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, Loader2, Clock, ArrowRight, Filter, ClipboardList, FileText, BarChart3, CreditCard, CalendarCheck, Megaphone, Trophy } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useStudentDashboard } from './StudentDashboardContext';

const FILTER_TABS = [
  { key: 'all', label: 'All' },
  { key: 'unread', label: 'Unread' },
  { key: 'read', label: 'Read' },
];

// Real (line) icons with a solid colour per notification type
const TYPE_ICONS = {
  assignment: { Icon: ClipboardList, cls: 'bg-orange-500' },
  exam: { Icon: FileText, cls: 'bg-blue-600' },
  result: { Icon: BarChart3, cls: 'bg-cyan-600' },
  fee: { Icon: CreditCard, cls: 'bg-emerald-600' },
  attendance: { Icon: CalendarCheck, cls: 'bg-teal-600' },
  notice: { Icon: Megaphone, cls: 'bg-rose-500' },
  announcement: { Icon: Megaphone, cls: 'bg-rose-500' },
  achievement: { Icon: Trophy, cls: 'bg-amber-500' },
  default: { Icon: Bell, cls: 'bg-indigo-600' },
};

const resolveNotifPath = (notification) => {
  // Teacher-feedback window alerts/notices open the feedback form.
  if (String(notification?.typeLabel || '').toLowerCase().startsWith('feedback_')
    || String(notification?.eventType || '').startsWith('FEEDBACK_WINDOW')) return '/student/teacherfeedback';
  const type = notification?.type?.toLowerCase();
  const relatedEntity = notification?.relatedEntity?.entityType?.toLowerCase();
  const typeLabel = String(notification?.typeLabel || '').toLowerCase();
  const text = `${notification?.title || ''} ${notification?.message || ''} ${typeLabel}`.toLowerCase();

  const hasExamRoutine = Array.isArray(notification?.examRoutine) && notification.examRoutine.length > 0;

  if (typeLabel === 'attendance_marked' || text.includes('attendance') || text.includes('marked present') || text.includes('marked absent')) return '/student/attendance';
  if (text.includes('achievement')) return '/student/achievements';
  if (relatedEntity === 'assignment' || type === 'assignment') return '/student/assignments';
  // Published exam-routine notices carry their own schedule table + PDF —
  // route to the notice itself rather than the generic exams list.
  if (hasExamRoutine) return `/student/noticeboard?notice=${notification._id}`;
  if (relatedEntity === 'exam' || type === 'exam') return '/student/exams';
  if (relatedEntity === 'result' || type === 'result') return '/student/results';
  if (type === 'notice' || type === 'announcement') return `/student/noticeboard?notice=${notification._id}`;
  if (type === 'class_note') return '/student/assignments-journal';
  return '/student/home';
};

const getTypeIcon = (notification) => {
  const type = notification?.type?.toLowerCase();
  const text = `${notification?.title || ''} ${notification?.message || ''}`.toLowerCase();
  if (text.includes('achievement')) return TYPE_ICONS.achievement;
  if (type && TYPE_ICONS[type]) return TYPE_ICONS[type];
  const typeLabel = String(notification?.typeLabel || '').toLowerCase();
  if (typeLabel.includes('attendance')) return TYPE_ICONS.attendance;
  return TYPE_ICONS.default;
};

// e.g. "27 Nov 2026, 10:45 AM"
const formatExactTime = (dateString) => {
  const d = new Date(dateString);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
};

// Who posted it: teacher → their photo; school admin / system → the school logo
const senderOf = (notification, school) => {
  const isTeacher = notification?.senderKind === 'teacher' || notification?.createdByType === 'teacher' || Boolean(notification?.createdByTeacherId);
  if (isTeacher) {
    return { name: notification?.senderName || notification?.createdByName || 'Teacher', photo: notification?.senderAvatar || '', kind: 'teacher' };
  }
  return { name: notification?.senderName || school?.name || 'School', photo: school?.logo || notification?.senderAvatar || '', kind: 'school' };
};
const initialsOf = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

const formatDateGroup = (dateString) => {
  const d = new Date(dateString);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  const diffDays = Math.floor((today - d) / 86400000);
  if (diffDays < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
};

const NotificationRow = ({ notification, onRead, onNavigate, school }) => {
  const isRead = Boolean(notification?.isRead);
  const icon = getTypeIcon(notification);
  const sender = senderOf(notification, school);
  const [photoFailed, setPhotoFailed] = useState(false);

  const handleClick = () => {
    if (!isRead) onRead(notification._id);
    onNavigate(resolveNotifPath(notification));
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`w-full text-left flex items-start gap-3 px-4 py-4 hover:bg-slate-50 transition-colors ${isRead ? '' : 'bg-indigo-50/30'}`}
    >
      {/* Poster: teacher photo / school logo, with the notification type as a small badge */}
      <div className="relative shrink-0">
        {sender.photo && !photoFailed ? (
          <img src={sender.photo} alt="" onError={() => setPhotoFailed(true)} className={`h-10 w-10 rounded-full border border-slate-200 bg-white ${sender.kind === 'school' ? 'object-contain p-0.5' : 'object-cover'}`} />
        ) : (
          <span className={`flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold text-white ${sender.kind === 'teacher' ? 'bg-violet-600' : 'bg-indigo-600'}`}>{initialsOf(sender.name)}</span>
        )}
        <span className={`absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white text-white shadow-sm ${icon.cls}`} aria-hidden="true"><icon.Icon className="h-2.5 w-2.5" strokeWidth={2.5} /></span>
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-2">
          <p className={`text-sm leading-snug line-clamp-1 ${isRead ? 'font-medium text-slate-600' : 'font-bold text-slate-900'}`}>
            {notification?.title || 'Notification'}
          </p>
          {!isRead && (
            <span className="mt-0.5 shrink-0 h-2 w-2 rounded-full bg-indigo-500" />
          )}
        </div>
        {notification?.message && (
          <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{notification.message}</p>
        )}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
          <span className="font-semibold text-slate-600">{sender.kind === 'teacher' ? sender.name : `${sender.name}`}</span>
          <span className="text-slate-300">·</span>
          <span className="inline-flex items-center gap-1" title={formatExactTime(notification?.createdAt)}>
            <Clock size={11} className="text-slate-400" />
            {formatExactTime(notification?.createdAt)}
          </span>
        </div>
      </div>
      <ArrowRight size={14} className="text-slate-300 mt-1 shrink-0" />
    </button>
  );
};

const StudentNotificationCenter = () => {
  const navigate = useNavigate();
  const [activeFilter, setActiveFilter] = useState('all');
  const {
    notifications,
    unreadNotificationCount: unreadCount,
    notificationsLoading: loading,
    markNotificationAsRead: markAsRead,
    markAllNotificationsAsRead: markAllAsRead,
    markModuleVisited,
    profile,
  } = useStudentDashboard();
  const school = { name: String(profile?.schoolName || '').trim(), logo: String(profile?.schoolLogo || '').trim() };

  useEffect(() => {
    markModuleVisited('notifications');
  }, [markModuleVisited, notifications]);

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (activeFilter === 'unread') return !n?.isRead;
      if (activeFilter === 'read') return Boolean(n?.isRead);
      return true;
    });
  }, [notifications, activeFilter]);

  const grouped = useMemo(() => {
    const groups = {};
    filtered.forEach((n) => {
      const key = formatDateGroup(n?.createdAt);
      if (!groups[key]) groups[key] = [];
      groups[key].push(n);
    });
    return Object.entries(groups);
  }, [filtered]);

  return (
    <div className="min-h-screen bg-slate-50 p-4 pb-10 sm:p-6 space-y-5">
      {/* Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-purple-600 p-5 shadow-lg shadow-indigo-200/60 sm:p-6">
        <div className="pointer-events-none absolute -right-8 -top-8 h-36 w-36 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-10 left-1/3 h-28 w-28 rounded-full bg-white/10" />
        <div className="relative flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
              <Bell className="h-5 w-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white sm:text-2xl">Notifications</h1>
              <p className="text-sm text-white/80">
                {loading ? 'Loading…' : unreadCount > 0 ? `${unreadCount} unread message${unreadCount !== 1 ? 's' : ''}` : 'All caught up!'}
              </p>
            </div>
          </div>
      {!loading && unreadCount > 0 && (
            <button
              type="button"
              onClick={markAllAsRead}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm hover:bg-white/30 transition-colors"
            >
              <CheckCheck size={13} />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {/* Stats row */}
      {!loading && notifications.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Total', value: notifications.length, color: 'from-slate-600 to-slate-700' },
            { label: 'Unread', value: unreadCount, color: 'from-indigo-500 to-indigo-600' },
            { label: 'Read', value: notifications.length - unreadCount, color: 'from-emerald-500 to-teal-600' },
          ].map(({ label, value, color }) => (
            <div key={label} className={`relative overflow-hidden rounded-2xl bg-gradient-to-br ${color} p-3.5 shadow-sm`}>
              <div className="pointer-events-none absolute -right-3 -top-3 h-14 w-14 rounded-full bg-white/10" />
              <p className="text-[11px] font-semibold text-white/80">{label}</p>
              <p className="mt-1 text-xl font-black text-white">{value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex items-center gap-2">
        <Filter size={13} className="text-slate-400 shrink-0" />
        <div className="flex gap-2 flex-wrap">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveFilter(tab.key)}
              className={`rounded-full border px-4 py-1.5 text-xs font-bold transition-all ${
                activeFilter === tab.key
                  ? 'border-indigo-500 bg-indigo-500 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              {tab.label}
              {tab.key === 'unread' && unreadCount > 0 && (
                <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  activeFilter === tab.key ? 'bg-white/25 text-white' : 'bg-indigo-100 text-indigo-700'
                }`}>
                  {unreadCount}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Notification list */}
      <div className="rounded-2xl border border-slate-100 bg-white shadow-sm overflow-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-14 text-slate-400">
            <Loader2 size={16} className="animate-spin" />
            <span className="text-sm">Loading notifications…</span>
          </div>
        ) : grouped.length === 0 ? (
          <div className="py-16 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
              <Bell size={24} className="text-slate-300" />
            </div>
            <p className="text-sm font-semibold text-slate-500">
              {activeFilter === 'unread' ? 'No unread notifications' :
               activeFilter === 'read' ? 'No read notifications' :
               'No notifications yet'}
            </p>
            <p className="mt-1 text-xs text-slate-400">Check back later for updates from your school.</p>
          </div>
        ) : (
          <div>
            {grouped.map(([dateLabel, items], groupIdx) => (
              <div key={dateLabel} className={groupIdx > 0 ? 'border-t border-slate-100' : ''}>
                <div className="px-4 py-2 bg-slate-50/80 border-b border-slate-100">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{dateLabel}</p>
                </div>
                <div className="divide-y divide-slate-50">
                  {items.map((n, itemIdx) => {
                    const id = String(n?._id || n?.id || n?.title || `${dateLabel}-${itemIdx}`);
                    return (
                      <NotificationRow
                        key={id}
                        notification={n}
                        onRead={markAsRead}
                        onNavigate={navigate}
                        school={school}
                      />
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentNotificationCenter;
