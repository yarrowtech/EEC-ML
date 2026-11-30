import React, { useState, useEffect, useRef, lazy, Suspense, Component } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion as Motion } from 'framer-motion';
import { AlertTriangle } from 'lucide-react';
import Sidebar from './Sidebar';
import Header from './Header';
import DashboardHome from './DashboardHome';
import { StudentDashboardProvider, useStudentDashboard } from './StudentDashboardContext';
import MobileBottomNav from './MobileBottomNav';
import { recordPageVisit } from '../utils/studentPageUsage';
import useDocumentTitle from '../hooks/useDocumentTitle';

// Lazy-loaded: each of these is only fetched when the student actually opens
// that tab, instead of all being bundled into the one chunk Dashboard ships
// on first load (LearningHub alone pulls in the ~6k-line AI Tutor screen).
const AttendanceView = lazy(() => import('./AttendanceView'));
const RoutineView = lazy(() => import('./RoutineView'));
const AssignmentView = lazy(() => import('./AssignmentView'));
const VirtualLab = lazy(() => import('./VirtualLab'));
const CoursesView = lazy(() => import('./CoursesView'));
const ResultsView = lazy(() => import('./ResultsView'));
const AchievementsView = lazy(() => import('./AchievementsView'));
const ThemeCustomizer = lazy(() => import('./ThemeCustomizer'));
const ProfileUpdate = lazy(() => import('./ProfileUpdate'));
const NoticeBoard = lazy(() => import('./NoticeBoard'));
const TeacherFeedback = lazy(() => import('./TeacherFeedback'));
const StudentChat = lazy(() => import('./StudentChat'));
const ExcuseLetter = lazy(() => import('./ExcuseLetter'));
const LearningHub = lazy(() => import('./LearningHub'));
const CommunityWall = lazy(() => import('./CommunityWall'));
const StudentCommunityWall = () => <CommunityWall role="student" />;
const StudentWellbeing = lazy(() => import('./StudentWellbeing'));
const LessonPlanStatusView = lazy(() => import('./LessonPlanStatusView'));
const StudentExamsView = lazy(() => import('./StudentExamsView'));
const AdmitCardsView = lazy(() => import('./AdmitCardsView'));
const HolidayListView = lazy(() => import('./HolidayListView'));
const StudentNotificationCenter = lazy(() => import('./StudentNotificationCenter'));
const StudentOnboarding = lazy(() => import('./StudentOnboarding'));
const LearningPathMapView = lazy(() => import('./LearningPathMapView'));
const MasteryView = lazy(() => import('./MasteryView'));
//const ErrorAnalysisView = lazy(() => import('./ErrorAnalysisView'));
const StudentHealthReport = lazy(() => import('./StudentHealthReport'));
const StudentComplaints = lazy(() => import('./StudentComplaints'));
const StudentMeetings = lazy(() => import('./StudentMeetings'));
const LongAnswerAssessment = lazy(() => import('./LongAnswerAssessment'));

// Per-route tab titles. The school name is appended automatically, so
// `/student/attendance` shows "Attendance · <School>". Falls back to "Student".
const VIEW_TITLES = {
  dashboard: 'Dashboard',
  home: 'Dashboard',
  learning: 'Learning',
  'smart-learning': 'Learning',
  'smart-learning-courses': 'Learning',
  'smart-learning-courses-reference': 'Learning',
  'smart-learning-tutor': 'AI Tutor',
  academics: 'Assignments',
  assignments: 'Assignments',
  'long-answer': 'Long Answer',
  'assignments-journal': 'Journal',
  'assignments-practice': 'Practice Questions',
  'assignments-lab': 'Virtual Lab',
  'assignments-flashcards': 'Flashcards',
  'assignments-academic-alcove': 'Community Wall',
  'study-materials': 'Study Materials',
  'practice-papers': 'Practice Papers',
  'my-paths': 'My Paths',
  attendance: 'Attendance',
  routine: 'Timetable',
  schedule: 'Timetable',
  exams: 'Exams',
  'admit-cards': 'Admit Cards',
  holidays: 'Holidays',
  'lesson-plan-status': 'Lesson Plan Status',
  courses: 'Courses',
  results: 'Results',
  health: 'Health Record',
  complaints: 'Complaints',
  meetings: 'Meetings',
  communication: 'Messages',
  chat: 'Messages',
  noticeboard: 'Notice Board',
  teacherfeedback: 'Teacher Feedback',
  'excuse-letter': 'Excuse Letter',
  wellness: 'Wellbeing',
  wellbeing: 'Wellbeing',
  achievements: 'Achievements',
  notifications: 'Notifications',
  'learning-path-map': 'Learning Path',
  mastery: 'Mastery Progress',
  //'error-analysis': 'Error Analysis',
  profile: 'Profile',
  themecustomizer: 'Appearance',
};

// All of these views render the same LearningHub component (it owns an
// internal tab bar). Treat them as one logical page so switching tabs inside
// it doesn't retrigger the page-level fade or remount the tab bar itself —
// only LearningHub's own content area should transition.
const LEARNING_HUB_VIEWS = [
  'learning', 'smart-learning', 'smart-learning-courses',
  'smart-learning-courses-reference', 'smart-learning-tutor',
  'study-materials', 'practice-papers', 'my-paths',
];

// Catches a lazy-chunk load failure (e.g. a stale tab after a new deploy
// changes chunk hashes) or any render crash in the student views, which
// would otherwise bubble past Suspense to an uncaught error and leave a
// blank white screen with no way to recover short of manually reloading.
class StudentDashboardErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen w-full items-center justify-center bg-gray-50 p-6">
          <div className="w-full max-w-md rounded-2xl border border-red-100 bg-white p-8 text-center shadow-sm">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-500">
              <AlertTriangle size={26} />
            </div>
            <h1 className="text-xl font-semibold text-slate-950">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-500">
              This page failed to load. Reloading usually fixes it, especially right after an app update.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-white shadow-md hover:opacity-90 transition-opacity"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

const normalizeViewFromPath = (pathname) => {
  if (
    pathname === '/student' ||
    pathname === '/student/' ||
    pathname === '/dashboard' ||
    pathname === '/dashboard/'
  ) {
    return 'dashboard';
  }
  const match = pathname.match(/^\/(student|dashboard)\/([^/]+).*$/);
  if (match?.[2]) return match[2];
  return 'dashboard';
};

// View wrappers live at module level: defining them inline inside
// DashboardContent made a brand-new component type on every render, so each
// context update (notification / chat / reminder polling) unmounted and
// remounted the whole page — the constant "refreshing" flash.
const SchoolAssignmentView = (props) => <AssignmentView {...props} defaultType="school" />;
const PracticeAssignmentView = (props) => <AssignmentView {...props} defaultType="eec" />;
const FlashcardAssignmentView = (props) => <AssignmentView {...props} defaultType="flashcard" />;
const JournalAssignmentView = React.forwardRef((props, ref) => (
  <AssignmentView {...props} ref={ref} defaultType="journal" />
));
JournalAssignmentView.displayName = 'JournalAssignmentView';

// `useStudentDashboard()` only sees data from an ancestor `StudentDashboardProvider` —
// it must be rendered as a child of the provider, not a sibling that merely
// renders the provider itself. `Dashboard` (below) supplies that provider;
// this component is where all the provider-dependent logic (and JSX) lives.
const DashboardContent = () => {
  const location = useLocation();
  const navigate = useNavigate();
  // Start open on desktop so the sidebar never renders collapsed and then
  // springs open after the first effect.
  const [sidebarOpen, setSidebarOpen] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth >= 1024 : false)
  );
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [chatThreadOpen, setIsChatBoxOpen] = useState(false);
  // An open conversation takes over the whole screen only on phones/tablets;
  // on desktop the chat stays inside the normal layout (header + sidebar).
  const isChatBoxOpen = chatThreadOpen && typeof window !== 'undefined' && window.innerWidth < 1024;
  const journalRef = useRef(null);
  const wasDesktopRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  );

  useEffect(() => {
    if (!location.pathname.startsWith('/dashboard')) return;
    const canonicalPath = location.pathname.replace('/dashboard', '/student');
    navigate(canonicalPath, { replace: true });
  }, [location.pathname, navigate]);

  const effectiveView = normalizeViewFromPath(location.pathname);

  useDocumentTitle(VIEW_TITLES[effectiveView] || 'Student');
  // Remember which pages this student uses, for personalised Quick Links
  useEffect(() => { recordPageVisit(effectiveView); }, [effectiveView]);

  // These views manage their own full-height internal layout (e.g. a sticky
  // composer pinned to the bottom) instead of flowing/scrolling like a normal
  // page, so they skip the trailing bottom-nav spacer and get flex-1/min-h-0
  // treatment to receive a definite height from their ancestors.
  // Topic reader scrolls inside its own panel on desktop (so its left nav can stay put).
  const isTopicReaderPath = location.pathname.includes('/smart-learning-courses/subject/') && location.pathname.includes('/topic/') && !location.pathname.includes('/assessment/');
  const isSubjectChaptersPath = /\/smart-learning-courses\/subject\/[^/]+\/?$/.test(location.pathname);
  const isSubjectsOverviewPath = /\/student\/smart-learning-courses\/?$/.test(location.pathname);
  const isAiTutorPath = /\/student\/(learning|smart-learning|smart-learning-tutor)\/?$/.test(location.pathname);
  // AI tutor: the portal top bar only on phones/tablets (desktop tutor has its own header)
  const hideHeaderForTutor = isAiTutorPath && typeof window !== 'undefined' && window.innerWidth >= 1024;
  const isContainedLearningPage = isSubjectsOverviewPath || isSubjectChaptersPath || isAiTutorPath || /\/student\/(study-materials|practice-papers|routine|assignments-lab|lesson-plan-status|holidays|noticeboard|chat|communication|meetings|complaints|achievements)\/?$/.test(location.pathname);
  // Community Wall has its own page header — hide the portal header there.
  const isCommunityWallPath = /\/student\/assignments-academic-alcove\/?$/.test(location.pathname);
  const isFullscreenView = effectiveView === 'excuse-letter'
    || (isTopicReaderPath && typeof window !== 'undefined' && window.innerWidth >= 1024)
    || effectiveView === 'assignments-journal'
    || (effectiveView === 'chat' && isChatBoxOpen)
    // Desktop chat fills the viewport (no page scroll) so it lines up with the sidebar.
    || ((effectiveView === 'chat' || effectiveView === 'communication') && typeof window !== 'undefined' && window.innerWidth >= 1024);

  // Chat has its own compact "Messages" header, so the app header is just
  // redundant vertical space on small screens — keep it on desktop/tablet.
  const isChatView = effectiveView === 'chat' || effectiveView === 'communication';

  // Chat gets the full width on desktop: collapse the sidebar on entering it and
  // restore the previous state when leaving.
  // The topic content reader also gets the full width (collapsed sidebar).
  const isTopicReaderView = /\/smart-learning-courses\/subject\/[^/]+\/topic\/[^/]+\/?$/.test(location.pathname);
  const collapseSidebarView = isChatView || isTopicReaderView;
  const sidebarBeforeChatRef = useRef(null);
  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth < 1024) return;
    if (collapseSidebarView) {
      if (sidebarBeforeChatRef.current === null) {
        setSidebarOpen((open) => {
          sidebarBeforeChatRef.current = open;
          return false;
        });
      }
    } else if (sidebarBeforeChatRef.current !== null) {
      setSidebarOpen(sidebarBeforeChatRef.current);
      sidebarBeforeChatRef.current = null;
    }
  }, [collapseSidebarView]);

  // Fade/remount key for the content area: LearningHub tabs share one key so
  // its own tab bar stays mounted while only its content swaps underneath.
  const pageKey = LEARNING_HUB_VIEWS.includes(effectiveView) ? 'learning-hub' : location.pathname;

  useEffect(() => {
    const syncSidebarForViewport = () => {
      if (typeof window === 'undefined') return;
      const isDesktop = window.innerWidth >= 1024;

      // Only change it when crossing the breakpoint — any other resize keeps
      // whatever the user chose (so a manual collapse stays collapsed).
      if (wasDesktopRef.current !== isDesktop) {
        setSidebarOpen(isDesktop);
        wasDesktopRef.current = isDesktop;
      }
    };
    syncSidebarForViewport();
    window.addEventListener('resize', syncSidebarForViewport);
    return () => window.removeEventListener('resize', syncSidebarForViewport);
  }, []);

  // Onboarding: show when profile loads and onboardingCompleted === false
  const { profile, refresh: refreshDashboard } = useStudentDashboard();
  useEffect(() => {
    if (profile && profile.onboardingCompleted === false) {
      setShowOnboarding(true);
    }
  }, [profile]);

  // Function to handle navigation
  const setActiveView = (view) => {
    const path = view === 'dashboard' ? '/student' : `/student/${view}`;
    navigate(path);
  };

  // Function to handle journal save from mobile nav
  const handleSaveJournal = () => {
    if (journalRef.current?.saveJournal) {
      journalRef.current.saveJournal();
    }
  };

  // Define view components in an object for cleaner code
  const viewComponents = {
    dashboard: DashboardHome,
    home: DashboardHome,
    learning: LearningHub,
    'smart-learning': LearningHub,
    'smart-learning-courses': LearningHub,
    'smart-learning-courses-reference': LearningHub,
    'smart-learning-tutor': LearningHub,
    academics: SchoolAssignmentView,
    attendance: AttendanceView,
    routine: RoutineView,
    schedule: RoutineView,
    exams: StudentExamsView,
    'admit-cards': AdmitCardsView,
    holidays: HolidayListView,
    'lesson-plan-status': LessonPlanStatusView,
    assignments: SchoolAssignmentView,
    'long-answer': LongAnswerAssessment,
    'assignments-journal': JournalAssignmentView,
    'assignments-practice': PracticeAssignmentView,
    // Teacher-made experiments: subjects → chapters → topics → experiments.
    'assignments-lab': VirtualLab,
    'assignments-flashcards': FlashcardAssignmentView,
    'assignments-academic-alcove': StudentCommunityWall,
    'study-materials': LearningHub,
    'practice-papers': LearningHub,
    'my-paths': LearningHub,
    courses: CoursesView,
    results: ResultsView,
    health: StudentHealthReport,
    complaints: StudentComplaints,
    meetings: StudentMeetings,
    communication: StudentChat,
    noticeboard: NoticeBoard,
    teacherfeedback: TeacherFeedback,
    chat: StudentChat,
    'excuse-letter': ExcuseLetter,
    wellness: StudentWellbeing,
    wellbeing: StudentWellbeing,
    achievements: AchievementsView,
    notifications: StudentNotificationCenter,
    'learning-path-map': LearningPathMapView,
    mastery: MasteryView,
    //'error-analysis': ErrorAnalysisView,
    profile: ProfileUpdate,
    themecustomizer: ThemeCustomizer,
  };

  useEffect(() => {
    if (!viewComponents[effectiveView]) {
      console.warn(`[Dashboard] Unknown student view "${effectiveView}" for path "${location.pathname}" — redirecting to dashboard home.`);
      navigate('/student', { replace: true });
    }
  }, [effectiveView, location.pathname, navigate]);

  // Upright tablet (768–1023px): full-width top bar above the icon rail.
  const TABLET_PORTRAIT_QUERY = '(min-width: 768px) and (max-width: 1023.98px)';
  const [isTabletPortrait, setIsTabletPortrait] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(TABLET_PORTRAIT_QUERY).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia(TABLET_PORTRAIT_QUERY);
    const onChange = () => setIsTabletPortrait(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  const renderContent = () => {
    const Component = viewComponents[effectiveView];

    if (Component) {
      return (
        <Component
          key={pageKey}
          ref={effectiveView === 'assignments-journal' ? journalRef : undefined}
          setActiveView={setActiveView}
          onChatOpenChange={setIsChatBoxOpen}
        />
      );
    } else {
      return <DashboardHome key={`dashboard-fallback:${location.pathname}`} setActiveView={setActiveView} />;
    }
  };

  return (
    <>
      <div className="flex h-dvh min-h-dvh w-full flex-col overflow-hidden bg-gray-200/80">
        {/* Upright tablet: the top bar runs the full width of the screen, edge to edge,
            above the icon rail and the page (a divider underneath). */}
        {/* Tablets show the top bar on Messages too */}
        {isTabletPortrait && !isTopicReaderPath && !hideHeaderForTutor && !isCommunityWallPath && effectiveView !== 'assignments-journal' && (
          <div className="relative z-40 shrink-0">
            <Header
              sidebarOpen={sidebarOpen}
              setSidebarOpen={setSidebarOpen}
              onOpenProfile={() => navigate('/student/profile')}
            />
          </div>
        )}
        <div className="relative flex min-h-0 w-full flex-1">
        <Sidebar
          activeView={effectiveView}
          isOpen={sidebarOpen}
          setIsOpen={setSidebarOpen}
        />
        <div
          className={`flex-1 flex flex-col h-full min-h-0 min-w-0 transition-all duration-300 ${sidebarOpen ? '' : ''
            } ${isFullscreenView || isContainedLearningPage ? 'overflow-hidden' : 'overflow-y-auto custom-scrollbar'} ${effectiveView === 'attendance' ? 'lg:overflow-hidden lg:max-[1025px]:portrait:overflow-y-auto' : ''}`}
        >
          {/* The sticky element must be the header's wrapper (a direct child of
              the scroll container) — sticky on <header> alone did nothing
              because its parent was exactly the header's height. */}
          {/* The topic reader is a focused full-height view — no portal header. */}
          {!isTabletPortrait && effectiveView !== 'chat' && !isChatBoxOpen && !isTopicReaderPath && !hideHeaderForTutor && !isCommunityWallPath && effectiveView !== 'assignments-journal' && (
            <div className={`sticky top-0 z-40 ${isChatView ? 'hidden lg:block' : ''}`}>
              <Header
                sidebarOpen={sidebarOpen}
                setSidebarOpen={setSidebarOpen}
                onOpenProfile={() => navigate('/student/profile')}
              />
            </div>
          )}
          <main className={`flex-1 min-h-0 ${isFullscreenView ? 'p-0' : ''} w-full flex flex-col`}>
            <Motion.div
              key={pageKey}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.38, ease: [0.4, 0, 0.2, 1] }}
              className={`w-full flex flex-col ${isFullscreenView || isContainedLearningPage ? 'flex-1 min-h-0' : ''} ${effectiveView === 'attendance' ? 'lg:min-h-0 lg:flex-1 lg:max-[1025px]:portrait:flex-none' : ''}`}
            >
              <Suspense
                fallback={
                  <div className="flex flex-1 items-center justify-center py-16" role="status">
                    <span className="sr-only">Loading</span>
                  </div>
                }
              >
                {renderContent()}
              </Suspense>
            </Motion.div>
            {!isFullscreenView && (
              <div className="h-16 sm:h-18 lg:hidden shrink-0" style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }} aria-hidden="true" />
            )}
          </main>
        </div>
        </div>
        {!isChatBoxOpen && (
          <MobileBottomNav activeView={effectiveView} onSaveJournal={handleSaveJournal} />
        )}
      </div>
      {showOnboarding && (
        <Suspense fallback={null}>
          <StudentOnboarding
            studentName={profile?.name || ''}
            onComplete={() => {
              setShowOnboarding(false);
              refreshDashboard?.();
            }}
          />
        </Suspense>
      )}
    </>
  );
};

const Dashboard = () => (
  <StudentDashboardErrorBoundary>
    <StudentDashboardProvider>
      <DashboardContent />
    </StudentDashboardProvider>
  </StudentDashboardErrorBoundary>
);

export default Dashboard;

