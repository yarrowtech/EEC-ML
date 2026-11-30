jest.mock('../middleware/authParent', () => jest.fn());
jest.mock('../models/ParentUser', () => ({ findById: jest.fn() }));
jest.mock('../models/StudentUser', () => ({ findOne: jest.fn() }));
jest.mock('../models/TeacherFeedback', () => ({ find: jest.fn() }));
jest.mock('../routes/studentRoute', () => ({
  feedbackHelpers: {
    buildTeacherFeedbackContext: jest.fn(),
    resolveTeacherFeedbackAvailability: jest.fn(),
  },
}));

const ParentUser = require('../models/ParentUser');
const StudentUser = require('../models/StudentUser');
const TeacherFeedback = require('../models/TeacherFeedback');
const { feedbackHelpers } = require('../routes/studentRoute');
const router = require('../routes/parentFeedbackRoutes');

test('parent status counts historical and legacy feedback for the matching teacher and subject', async () => {
  const childId = '507f1f77bcf86cd799439011';
  const oldDate = new Date('2026-01-15');
  const recentDate = new Date('2026-11-20');
  ParentUser.findById.mockReturnValue({ select: () => ({ lean: async () => ({ childrenIds: [childId] }) }) });
  StudentUser.findOne.mockReturnValue({ select: () => ({ lean: async () => ({ _id: childId, schoolId: 'school' }) }) });
  feedbackHelpers.resolveTeacherFeedbackAvailability.mockResolvedValue({ settings: { startDate: '2026-11-01' } });
  feedbackHelpers.buildTeacherFeedbackContext.mockResolvedValue({ contexts: [
    { teacherId: 'teacher-1', subjectId: 'math', subjectName: 'Mathematics' },
    { teacherId: 'teacher-1', subjectId: 'science', subjectName: 'Science' },
    { teacherId: 'teacher-2', subjectId: 'math', subjectName: 'Mathematics' },
  ] });
  TeacherFeedback.find.mockReturnValue({ select: () => ({ sort: () => ({ lean: async () => [
    { teacherId: 'teacher-1', subjectId: 'science', subjectName: 'Science', createdAt: recentDate },
    { teacherId: 'teacher-1', subjectName: ' mathematics ', createdAt: oldDate },
  ] }) }) });
  const handler = router.stack.find((layer) => layer.route.path === '/context').route.stack[1].handle;
  const res = { json: jest.fn() };

  await handler({ user: { id: 'parent' }, query: { childId } }, res);

  expect(TeacherFeedback.find).toHaveBeenCalledWith({ studentId: childId, respondentType: { $ne: 'parent' } });
  const { teachers, summary } = res.json.mock.calls[0][0];
  expect(teachers.map(({ submitted, submittedAt }) => [submitted, submittedAt])).toEqual([
    [true, oldDate], [true, recentDate], [false, null],
  ]);
  expect(summary).toEqual({ total: 3, submitted: 2 });
});
