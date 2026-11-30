import React, { useState } from 'react';
import {
  Home, FileBadge, BookOpen, Calendar, CalendarDays, MessageCircle, CircleUserRound,
  X, FileText, NotebookPen, Target, BarChart3, Users,
  Brain, Save, LogOut, GraduationCap, Bell, Heart, Zap,
  ClipboardCheck, FlaskConical, LayoutGrid, Star, Video, AlertOctagon, Activity, Trophy, CalendarClock,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import { AUTH_NOTICE, logoutAndRedirect } from '../utils/authSession';
import { useStudentDashboard } from './StudentDashboardContext';
import ConfirmDialog from './ConfirmDialog';
import { getStudentModuleNotificationCount } from '../utils/moduleNotificationUtils';

/* ─── Sub-menu definitions — the same groups and pages as the desktop sidebar ── */
const subMenus = {
  learn: {
    title: 'Academics',
    gradient: 'from-violet-600 to-indigo-600',
    items: [
      { id: 'smart-learning-courses', name: 'My Subjects',      icon: GraduationCap,  color: 'bg-violet-500', desc: 'Chapters & lessons' },
      { id: 'learning',               name: 'AI Tutor',         icon: Brain,          color: 'bg-violet-500', desc: 'Ask anything' },
      { id: 'study-materials',        name: 'Study Materials',  icon: BookOpen,       color: 'bg-violet-500', desc: 'Notes & files' },
      { id: 'assignments',            name: 'Assignments',      icon: FileText,       color: 'bg-violet-500', desc: 'Submit & track' },
      { id: 'practice-papers',        name: 'Practice',         icon: ClipboardCheck, color: 'bg-violet-500', desc: 'Tryouts' },
      { id: 'assignments-lab',        name: 'Virtual Lab',      icon: FlaskConical,   color: 'bg-violet-500', desc: 'Experiments' },
      { id: 'assignments-journal',    name: 'Learning Journal', icon: NotebookPen,    color: 'bg-violet-500', desc: 'My notes' },
      { id: 'results',                name: 'Results',          icon: BarChart3,      color: 'bg-violet-500', desc: 'Grades' },
    ],
  },
  school: {
    title: 'School Life',
    gradient: 'from-violet-600 to-indigo-600',
    items: [
      { id: 'routine',            name: 'Class Timetable',   icon: Calendar,      color: 'bg-violet-500', desc: 'Class schedule' },
      { id: 'attendance',         name: 'Attendance',        icon: Users,         color: 'bg-violet-500', desc: 'Track presence' },
      { id: 'exams',              name: 'Examinations',      icon: FileText,      color: 'bg-violet-500', desc: 'Exam routine' },
      { id: 'admit-cards',        name: 'Admit Cards',       icon: FileBadge,     color: 'bg-violet-500', desc: 'Download' },
      { id: 'lesson-plan-status', name: 'Syllabus',          icon: BookOpen,      color: 'bg-violet-500', desc: 'Course status' },
      { id: 'holidays',           name: 'Holidays & Events', icon: CalendarClock, color: 'bg-violet-500', desc: 'Holiday list' },
      { id: 'noticeboard',        name: 'Notice Board',      icon: Bell,          color: 'bg-violet-500', desc: 'Announcements' },
    ],
  },
  more: {
    title: 'More',
    gradient: 'from-violet-600 to-indigo-600',
    items: [
      // Communication
      { id: 'teacherfeedback', name: 'Teacher Feedback',        icon: Star,          color: 'bg-violet-500', desc: 'For your teachers' },
      { id: 'meetings',        name: 'PTM', icon: Video,         color: 'bg-violet-500', desc: 'PTM schedule' },
      { id: 'excuse-letter',   name: 'Leave Letters',           icon: FileText,      color: 'bg-violet-500', desc: 'Request leave' },
      { id: 'complaints',      name: 'Complaints & Support',    icon: AlertOctagon,  color: 'bg-violet-500', desc: 'Raise an issue' },
      // Wellbeing & Development
      { id: 'wellbeing',       name: 'Emotional Wellbeing',     icon: Heart,         color: 'bg-violet-500', desc: 'Check-in' },
      { id: 'health',          name: 'Health Records',          icon: Activity,      color: 'bg-violet-500', desc: 'Health' },
      { id: 'achievements',    name: 'Achievements',            icon: Trophy,        color: 'bg-violet-500', desc: 'Certificates' },
      // Community
      { id: 'assignments-academic-alcove', name: 'Community Wall', icon: Target,     color: 'bg-violet-500', desc: 'Posts & polls' },
    ],
  },
};

// Each app icon gets its own colour (cycled), like a phone home screen
const ICON_PALETTE = ['bg-violet-500', 'bg-sky-500', 'bg-emerald-500', 'bg-rose-500', 'bg-amber-500', 'bg-indigo-500', 'bg-teal-500', 'bg-pink-500', 'bg-orange-500', 'bg-cyan-500', 'bg-lime-600', 'bg-fuchsia-500'];

/* ─── Bottom-nav tab definitions (5 tabs — the rest live under "More") ──── */
const navItems = [
  { id: 'dashboard', label: 'Home',     icon: Home,          path: '/student' },
  { id: 'learn',     label: 'Academics', icon: GraduationCap, subMenu: 'learn' },
  { id: 'school',    label: 'School',    icon: BookOpen,      subMenu: 'school' },
  { id: 'chat',      label: 'Messages', icon: MessageCircle, path: '/student/chat' },
  // More = only the pages that have no tab of their own in this bar
  { id: 'more',      label: 'More',     icon: LayoutGrid,    subMenu: 'more' },
];

// Every view served by the Learning hub — legacy ids keep deep links alive.
const LEARNING_HUB_VIEWS = [
  'learning', 'smart-learning', 'smart-learning-courses',
  'smart-learning-courses-reference', 'smart-learning-tutor',
  'study-materials', 'practice-papers',
];

/* ─── Helper ─────────────────────────────────────────────────────────────── */
const isViewInSubMenu = (menuKey, activeView) => {
  if (menuKey === 'learn' && LEARNING_HUB_VIEWS.includes(activeView)) return true;
  return subMenus[menuKey]?.items.some(
    (item) => activeView === item.id || activeView.startsWith(`${item.id}-`)
  ) ?? false;
};

/* ─── Component ─────────────────────────────────────────────────────────── */
const MobileBottomNav = ({ activeView, onSaveJournal }) => {
  const navigate = useNavigate();
  const [openMenu, setOpenMenu] = useState(null);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  // Shared with Sidebar via StudentDashboardContext — see its comment for why
  // this used to be a second independent poller.
  const { unreadChatCount, notifications, moduleSeenState, chatSeenCount, profile } = useStudentDashboard();
  const profilePhoto = String(profile?.profilePic || profile?.avatar || '').trim();
  const [photoFailed, setPhotoFailed] = useState(false);
  const getModuleCount = (moduleId) => getStudentModuleNotificationCount(notifications, moduleId, unreadChatCount, moduleSeenState, chatSeenCount);


  const handleTabPress = (item) => {
    if (item.action === 'profile-menu') {
      setOpenMenu(null);
      setShowProfileMenu((prev) => !prev);
      return;
    }
    setShowProfileMenu(false);
    if (item.subMenu) {
      setOpenMenu((prev) => (prev === item.subMenu ? null : item.subMenu));
    } else {
      setOpenMenu(null);
      navigate(item.path);
    }
  };

  const handleCardPress = (child) => {
    setOpenMenu(null);
    if (child.action === 'logout') {
      setShowLogoutConfirm(true);
      return;
    }
    navigate(`/student/${child.id}`);
  };

  const currentMenu = openMenu ? subMenus[openMenu] : null;

  return (
    <>
      <ConfirmDialog
        open={showLogoutConfirm}
        onOpenChange={setShowLogoutConfirm}
        onConfirm={() => logoutAndRedirect({ navigate, notice: AUTH_NOTICE.LOGGED_OUT })}
        icon={LogOut}
        title="Confirm logout"
        description="Are you sure you want to log out? Any unsaved changes will be lost."
        confirmLabel="Logout"
      />

      {/* Tap-outside layer for the tab pop-up menus */}
      {openMenu && currentMenu && activeView !== 'assignments-journal' && (
        <div className="fixed inset-0 z-40 bg-black/10 lg:hidden" onClick={() => setOpenMenu(null)} />
      )}

      {/* ── Profile pop-up (Profile / Logout), like the teacher portal ── */}
      {showProfileMenu && (
        <>
          <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setShowProfileMenu(false)} />
          <div role="menu" className="animate-slide-up-panel fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] right-2 z-50 w-52 overflow-hidden rounded-2xl border border-gray-100 bg-white p-1.5 shadow-2xl sm:right-4 lg:hidden">
            <button type="button" role="menuitem" onClick={() => { setShowProfileMenu(false); navigate('/student/profile'); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-gray-700 hover:bg-amber-50 active:scale-[.98]">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-amber-600"><CircleUserRound size={17} /></span>
              Profile
            </button>
            <button type="button" role="menuitem" onClick={() => { setShowProfileMenu(false); setShowLogoutConfirm(true); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-semibold text-red-500 hover:bg-red-50 active:scale-[.98]">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-50 text-red-500"><LogOut size={16} /></span>
              Logout
            </button>
          </div>
        </>
      )}

      {/* ── Bottom nav bar ───────────────────────────────────────────────── */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-50 lg:hidden bg-white border-t border-gray-100 shadow-[0_-4px_20px_rgba(0,0,0,0.07)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {/* Special Journal Save Footer */}
        {activeView === 'assignments-journal' && onSaveJournal ? (
          <div className="flex items-center justify-between px-4 sm:px-6 h-16 sm:h-18 gap-3 sm:gap-4 max-w-2xl mx-auto">
            <button
              onClick={() => navigate('/student')}
              className="flex items-center justify-center w-10 h-10 sm:w-12 sm:h-12 rounded-lg text-gray-500 hover:bg-gray-100 active:scale-90 transition-all"
            >
              <Home size={20} className="sm:w-6 sm:h-6" />
            </button>
            <button
              onClick={onSaveJournal}
              className="flex-1 flex items-center justify-center gap-2 h-11 sm:h-12 rounded-full text-white font-bold text-sm sm:text-base active:scale-95 transition-all shadow-lg"
              style={{
                background: '#3d5a45',
                boxShadow: '0 4px 14px -3px rgba(61,90,69,0.45)',
              }}
            >
              <Save size={18} className="sm:w-5 sm:h-5" />
              Save Entry
            </button>
            <button
              onClick={() => setOpenMenu('learn')}
              className="flex items-center justify-center w-10 h-10 sm:w-12 sm:h-12 rounded-lg text-gray-500 hover:bg-gray-100 active:scale-90 transition-all"
            >
              <BookOpen size={20} className="sm:w-6 sm:h-6" />
            </button>
          </div>
        ) : (
          /* Default Navigation */
          <div className="flex items-stretch h-16 sm:h-18 max-w-2xl mx-auto">
            {navItems.map((item, tabIdx) => {
              const Icon = item.icon;
              const menuOpen = Boolean(item.subMenu) && openMenu === item.subMenu;
              const menu = item.subMenu ? subMenus[item.subMenu] : null;
              // first tab opens to the right, last to the left, others centred over the tab
              const align = tabIdx === 0 ? 'left-1 origin-bottom-left' : tabIdx === navItems.length - 1 ? 'right-1 origin-bottom-right' : 'left-1/2 -translate-x-1/2 origin-bottom';
              const notificationCount = item.subMenu
                ? subMenus[item.subMenu].items.reduce((total, child) => total + getModuleCount(child.id), 0)
                : getModuleCount(item.id);

              const isActive = item.subMenu
                ? openMenu === item.subMenu || isViewInSubMenu(item.subMenu, activeView)
                : item.id === 'dashboard'
                ? activeView === 'dashboard' || activeView === 'home'
                : item.action === 'profile-menu'
                ? showProfileMenu || activeView === item.id
                : activeView === item.id;

              return (
                <div key={item.id} className="relative flex min-w-0 flex-1">
                <AnimatePresence>
                  {menuOpen && menu && (
                    <div className={`absolute bottom-full z-50 mb-2 ${align}`}>
                    <Motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.92 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.92 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                      role="menu"
                      aria-label={menu.title}
                      className="w-60 max-w-[calc(100vw-1rem)] overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-[0_16px_40px_-16px_rgba(15,23,42,0.3),0_4px_12px_rgba(15,23,42,0.08)]"
                    >
                      <p className="border-b border-slate-100 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wide text-violet-700">{menu.title}</p>
                      <div className="max-h-[60vh] overflow-y-auto p-1.5">
                        {menu.items.map((child, idx) => {
                          const ChildIcon = child.icon;
                          const childActive = activeView === child.id || activeView.startsWith(`${child.id}-`);
                          const count = child.action === 'logout' ? 0 : getModuleCount(child.id);
                          return (
                            <button
                              key={child.id}
                              type="button"
                              role="menuitem"
                              onClick={() => handleCardPress(child)}
                              className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm font-medium transition ${childActive ? 'bg-violet-50 text-violet-700' : 'text-slate-700 hover:bg-slate-50'}`}
                            >
                              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${ICON_PALETTE[idx % ICON_PALETTE.length]}`}>
                                <ChildIcon size={16} strokeWidth={2} />
                              </span>
                              <span className="min-w-0 flex-1 truncate">{child.name}</span>
                              {count > 0 && (
                                <span className="flex min-h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">{count > 99 ? '99+' : count}</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </Motion.div>
                    </div>
                  )}
                </AnimatePresence>
                <button
                  type="button"
                  onClick={() => handleTabPress(item)}
                  aria-haspopup={item.subMenu ? 'menu' : undefined}
                  aria-expanded={item.subMenu ? menuOpen : undefined}
                  className="flex w-full min-w-0 flex-col items-center justify-center gap-1 active:scale-90 transition-transform"
                >
                  <div
                    // Fixed-size slot so every tab's icon (and its label below)
                    // sits on the same line whether active, an icon or a photo.
                    className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-200 sm:h-11 sm:w-11 ${
                      isActive ? 'bg-amber-500 shadow-sm shadow-amber-200/60' : ''
                    }`}
                  >
                    {item.avatar && profilePhoto && !photoFailed ? (
                      <img
                        src={profilePhoto}
                        alt=""
                        onError={() => setPhotoFailed(true)}
                        className={`h-8 w-8 rounded-full object-cover sm:h-9 sm:w-9 ${isActive ? 'ring-2 ring-white' : 'ring-1 ring-gray-200'}`}
                      />
                    ) : (
                      <Icon
                        size={22}
                        strokeWidth={isActive ? 2.3 : 1.75}
                        className={`sm:w-6 sm:h-6 transition-colors ${isActive ? 'text-white' : 'text-gray-400'}`}
                      />
                    )}
                    {notificationCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold leading-[18px] text-center shadow">
                        {notificationCount > 99 ? '99+' : notificationCount}
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] sm:text-[11px] leading-none truncate transition-all ${
                      isActive ? 'font-bold text-amber-600' : 'font-semibold text-gray-400'
                    }`}
                  >
                    {item.label}
                  </span>
                  {/* <span
                    className={`h-1 w-1 rounded-full bg-amber-500 transition-opacity duration-200 ${
                      isActive ? 'opacity-100' : 'opacity-0'
                    }`}
                    aria-hidden="true"
                  /> */}
                </button>
                </div>
              );
            })}
          </div>
        )}
      </nav>
    </>
  );
};

export default MobileBottomNav;
