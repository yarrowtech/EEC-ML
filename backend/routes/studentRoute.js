const express = require('express');
const { computeSessionAttendance, summarizeStudentAttendance, resolveSessionWindow, dayKey } = require('../utils/sessionAttendance');
const router = express.Router();
const { studentDashboardCache } = require('../utils/responseCache');
const mongoose = require('mongoose');
const StudentUser = require('../models/StudentUser');
const { isLoginBlockedStudentStatus, STUDENT_BLOCKED_MESSAGE } = require('../utils/studentStatus');
const ParentUser = require('../models/ParentUser');
const { autoAssignFeeStructure } = require('../services/feeService');
const Class = require('../models/Class');
const AcademicYear = require('../models/AcademicYear');
const PromotionHistory = require('../models/PromotionHistory');
const Timetable = require('../models/Timetable');
const ExamResult = require('../models/ExamResult');
const Exam = require('../models/Exam');
const StudentJournalEntry = require('../models/StudentJournalEntry');
const TutorConversation = require('../models/TutorConversation');
const TeacherAllocation = require('../models/TeacherAllocation');
const ClassModel = require('../models/Class');
const Section = require('../models/Section');
const StudentProgress = require('../models/StudentProgress');
const Assignment = require('../models/Assignment');
const TeacherUser = require('../models/TeacherUser');
const TeacherFeedback = require('../models/TeacherFeedback');
const { normalizeClassName } = require('../utils/teacherAllocationScope');
const School = require('../models/School');
const SupportRequest = require('../models/SupportRequest');
const StudentObservation = require('../models/StudentObservation');
const StudentHealthLog = require('../models/StudentHealthLog');
const StudentEnrollmentDraft = require('../models/StudentEnrollmentDraft');
const Wellbeing = require('../models/Wellbeing');
const Principal = require('../models/Principal');
const Admin = require('../models/Admin');
const Room = require('../models/Room');
const Building = require('../models/Building');
const Floor = require('../models/Floor');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const adminAuth = require('../middleware/adminAuth');
const { generatePassword } = require('../utils/generator');
const { logger } = require('../utils/logger');
const { buildRollAllocator } = require('../utils/rollAllocator');
const { deriveGuardianMeta } = require('../utils/guardianMeta');
const extractPopulatedDoc = (doc) => {
  if (doc && typeof doc.toJSON === 'function') {
    return doc.toJSON();
  }
  if (doc && typeof doc.toObject === 'function') {
    return doc.toObject();
  }
  return doc || null;
};

const extractSchoolInfo = (school = null) => {
  const payload = extractPopulatedDoc(school);
  if (!payload || typeof payload !== 'object') return null;
  return {
    id: payload._id || payload.id || null,
    name: payload.name || '',
    code: payload.code || '',
    address: payload.address || '',
    logo: payload.logo?.secure_url || payload.logo?.url || null,
  };
};

const resolvePhotoValue = (value) => {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object') {
    return value.secure_url || value.url || value.path || null;
  }
  return null;
};

const resolveProfilePhoto = (studentDoc) => {
  const direct = resolvePhotoValue(studentDoc?.profilePic);
  if (direct) return direct;
  return null;
};

const formatStudentComplaint = (complaint) => ({
  id: complaint?._id,
  ticketNumber: complaint?.ticketNumber || '',
  title: complaint?.subject || 'Complaint',
  description: complaint?.message || '',
  category: complaint?.category || 'General',
  priority: complaint?.priority || 'medium',
  status: complaint?.status || 'open',
  owner: complaint?.owner || 'School Admin',
  resolutionNotes: complaint?.resolutionNotes || '',
  createdAt: complaint?.createdAt || null,
  updatedAt: complaint?.updatedAt || null,
});

const findStudentClassTeacher = async (student) => {
  if (!student?.schoolId || !student?.grade) return null;
  const classFilter = { schoolId: student.schoolId, name: student.grade };
  if (student.campusId) classFilter.campusId = student.campusId;
  const classDoc = await Class.findOne(classFilter).lean();
  if (!classDoc) return null;

  const sectionDoc = student.section
    ? await Section.findOne({
        schoolId: student.schoolId,
        classId: classDoc._id,
        name: student.section,
        ...(student.campusId ? { campusId: student.campusId } : {}),
      }).lean()
    : null;
  const allocation = await TeacherAllocation.findOne({
    schoolId: student.schoolId,
    classId: classDoc._id,
    ...(sectionDoc ? { sectionId: sectionDoc._id } : {}),
    isClassTeacher: true,
  })
    .populate('teacherId', 'name email phone')
    .lean();
  return allocation?.teacherId || null;
};

const resolveAdmissionYear = (value) => {
  if (!value) return new Date().getFullYear();
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().getFullYear();
  }
  return parsed.getFullYear();
};

const resolveAdmissionDate = (value) => {
  if (!value) return undefined;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return undefined;
  }
  return parsed;
};

const normalizeTags = (tags) => {
  if (!tags) return [];
  if (Array.isArray(tags)) {
    return tags
      .map((tag) => String(tag || '').trim())
      .filter(Boolean);
  }
  return String(tags)
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
};
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const normalizeString = (value = '') => String(value || '').trim().toLowerCase();
const padNumber = (value, size = 3) => String(value).padStart(size, '0');
const normalizeOrgPrefix = (adminUsername) => {
  const normalized = String(adminUsername || '')
    .trim()
    .toUpperCase()
    .replace(/^EEC[-_]?/, '')
    .replace(/[^A-Z0-9-]/g, '');
  return normalized || 'SCH';
};
// Two-digit code that identifies the student's enrolment session. It is derived
// from the *active academic year* (its name / dates) — NOT the calendar date — so
// every student admitted while "2025-2026" is active gets the same code, even if
// the calendar has rolled into 2026. It only changes when a new session is activated.
const deriveSessionCode = (yearDoc, fallbackYear) => {
  const name = String(yearDoc?.name || '').trim();
  const groups = name.match(/\d{2,4}/g);
  if (groups && groups.length) return groups[groups.length - 1].slice(-2).padStart(2, '0');
  const d = yearDoc?.endDate || yearDoc?.startDate;
  if (d && !Number.isNaN(new Date(d).getTime())) return String(new Date(d).getFullYear()).slice(-2);
  return String(fallbackYear || new Date().getFullYear()).slice(-2);
};
const resolveStudentPrefix = ({ adminUsername, sessionCode }) =>
  `${normalizeOrgPrefix(adminUsername)}-STD-${sessionCode}-`;
const resolveParentPrefix = ({ adminUsername, sessionCode }) =>
  `${normalizeOrgPrefix(adminUsername)}-PTA-${sessionCode}-`;
const getNextStudentUsername = async ({ schoolId, campusId, prefix }) => {
  const regex = new RegExp(`^${escapeRegex(prefix)}\\d+$`);
  const filter = {
    schoolId,
    username: { $regex: regex },
  };
  if (campusId) filter.campusId = campusId;
  const users = await StudentUser.find(filter).select('username').lean();
  let maxSequence = 0;
  users.forEach((user) => {
    const value = String(user?.username || '');
    const match = value.match(/(\d+)$/);
    const seq = match ? Number(match[1]) : 0;
    if (Number.isFinite(seq) && seq > maxSequence) maxSequence = seq;
  });
  return `${prefix}${padNumber(maxSequence + 1)}`;
};
const getNextParentUsername = async ({ schoolId, campusId, prefix }) => {
  const regex = new RegExp(`^${escapeRegex(prefix)}\\d+$`);
  const filter = {
    schoolId,
    username: { $regex: regex },
  };
  if (campusId) filter.campusId = campusId;
  const users = await ParentUser.find(filter).select('username').lean();
  let maxSequence = 0;
  users.forEach((user) => {
    const value = String(user?.username || '');
    const match = value.match(/(\d+)$/);
    const seq = match ? Number(match[1]) : 0;
    if (Number.isFinite(seq) && seq > maxSequence) maxSequence = seq;
  });
  return `${prefix}${padNumber(maxSequence + 1)}`;
};

// Auto admission number: ADM/<year>/<0001> — sequential per school (+ campus).
const getNextAdmissionNumber = async ({ schoolId, campusId, admissionYear }) => {
  const year = String(admissionYear || new Date().getFullYear());
  const prefix = `ADM/${year}/`;
  const filter = { schoolId, admissionNumber: { $regex: `^${escapeRegex(prefix)}\\d+$` } };
  if (campusId) filter.campusId = campusId;
  const rows = await StudentUser.find(filter).select('admissionNumber').lean();
  let max = 0;
  rows.forEach((r) => {
    const m = String(r?.admissionNumber || '').match(/(\d+)$/);
    const n = m ? Number(m[1]) : 0;
    if (Number.isFinite(n) && n > max) max = n;
  });
  return `${prefix}${padNumber(max + 1, 4)}`;
};

// Auto application id: APP/<year>/<0001> — sequential per school (+ campus).
const getNextApplicationId = async ({ schoolId, campusId, admissionYear }) => {
  const year = String(admissionYear || new Date().getFullYear());
  const prefix = `APP/${year}/`;
  const filter = { schoolId, applicationId: { $regex: `^${escapeRegex(prefix)}\\d+$` } };
  if (campusId) filter.campusId = campusId;
  const rows = await StudentUser.find(filter).select('applicationId').lean();
  let max = 0;
  rows.forEach((r) => {
    const m = String(r?.applicationId || '').match(/(\d+)$/);
    const n = m ? Number(m[1]) : 0;
    if (Number.isFinite(n) && n > max) max = n;
  });
  return `${prefix}${padNumber(max + 1, 4)}`;
};


const buildTeacherFeedbackContext = async (studentDoc = null) => {
  const fallback = { classDoc: null, contexts: [] };
  if (!studentDoc || !studentDoc.schoolId) return fallback;

  const resolvedGrade = String(studentDoc.grade || '').trim();
  if (!resolvedGrade) return fallback;

  const classFilter = {
    schoolId: studentDoc.schoolId,
    name: resolvedGrade
  };
  if (studentDoc.campusId) {
    classFilter.campusId = studentDoc.campusId;
  }

  let classDoc = await Class.findOne(classFilter).lean();
  if (!classDoc) {
    classDoc = await Class.findOne({
      ...classFilter,
      name: { $regex: `^${escapeRegex(resolvedGrade)}$`, $options: 'i' }
    }).lean();
  }

  if (!classDoc) {
    return fallback;
  }

  const timetableFilter = {
    schoolId: studentDoc.schoolId,
    classId: classDoc._id
  };
  if (studentDoc.campusId) {
    timetableFilter.campusId = studentDoc.campusId;
  }

  const timetables = await Timetable.find(timetableFilter)
    .populate('sectionId', 'name')
    .populate('entries.subjectId', 'name')
    .populate('entries.teacherId', 'name profilePic subject')
    .lean();

  if (!Array.isArray(timetables) || timetables.length === 0) {
    return { classDoc, contexts: [] };
  }

  const normalizedSection = normalizeString(studentDoc.section);
  const scopedTimetables = normalizedSection
    ? timetables.filter(tt => normalizeString(tt?.sectionId?.name) === normalizedSection)
    : timetables;

  const effectiveTimetables = scopedTimetables.length > 0 ? scopedTimetables : timetables;

  const comboMap = new Map();

  effectiveTimetables.forEach(tt => {
    const sectionName = tt.sectionId?.name || studentDoc.section || '';
    const sectionId = tt.sectionId?._id || null;

    (tt.entries || []).forEach(entry => {
      if (!entry?.teacherId) return;
      const teacherId = entry.teacherId?._id || entry.teacherId;
      if (!teacherId) return;

      const subjectName = entry.subjectId?.name || entry.subjectName || entry.subject || 'Subject';
      const subjectId = entry.subjectId?._id || null;
      const key = `${teacherId}-${subjectId || subjectName}`;

      const scheduleEntry = entry.dayOfWeek
        ? {
            dayOfWeek: entry.dayOfWeek,
            period: entry.period,
            time: entry.startTime && entry.endTime ? `${entry.startTime} - ${entry.endTime}` : entry.startTime || ''
          }
        : null;

      if (!comboMap.has(key)) {
        comboMap.set(key, {
          contextId: key,
          teacherId: teacherId.toString(),
          teacherName: entry.teacherId?.name || 'Teacher',
          teacherProfilePic: entry.teacherId?.profilePic || '',
          teacherSubject: entry.teacherId?.subject || '',
          subjectId: subjectId ? subjectId.toString() : null,
          subjectName,
          classId: classDoc._id,
          className: classDoc.name,
          sectionId,
          sectionName,
          scheduleTimes: scheduleEntry ? [scheduleEntry] : []
        });
      } else if (scheduleEntry) {
        comboMap.get(key).scheduleTimes.push(scheduleEntry);
      }
    });
  });

  return {
    classDoc,
    contexts: Array.from(comboMap.values())
  };
};

const formatDateLabel = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
};

const resolveTeacherFeedbackAvailability = async (schoolId) => {
  if (!schoolId) {
    return {
      isOpen: false,
      reason: 'feedback_not_configured',
      message: 'Teacher feedback is not available right now.',
      settings: { enabled: false, startDate: null, endDate: null },
    };
  }

  const activeSession = await AcademicYear.findOne({ schoolId, isActive: true }).select('_id').lean();
  if (!activeSession) {
    return {
      isOpen: false,
      reason: 'feedback_not_configured',
      message: 'Teacher feedback is not available right now.',
      settings: { enabled: false, startDate: null, endDate: null },
    };
  }

  const school = await School.findById(schoolId).select('teacherFeedbackWindows').lean();
  const settings = (school?.teacherFeedbackWindows || []).find(
    (window) => String(window.sessionId) === String(activeSession._id)
  ) || {};
  const enabled = Boolean(settings.enabled);
  const startDate = settings.startDate ? new Date(settings.startDate) : null;
  const endDate = settings.endDate ? new Date(settings.endDate) : null;
  const now = new Date();

  if (!enabled) {
    return {
      isOpen: false,
      reason: 'feedback_disabled',
      message: 'Teacher feedback has not been started by school admin.',
      settings: { enabled, startDate, endDate },
    };
  }

  if (!startDate || !endDate || Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
    return {
      isOpen: false,
      reason: 'feedback_not_configured',
      message: 'Teacher feedback timeframe is not configured by school admin.',
      settings: { enabled, startDate: startDate || null, endDate: endDate || null },
    };
  }

  if (now < startDate) {
    return {
      isOpen: false,
      reason: 'feedback_not_started',
      message: `Teacher feedback will start on ${formatDateLabel(startDate)}.`,
      settings: { enabled, startDate, endDate },
    };
  }

  if (now > endDate) {
    return {
      isOpen: false,
      reason: 'feedback_closed',
      message: `Teacher feedback closed on ${formatDateLabel(endDate)}.`,
      settings: { enabled, startDate, endDate },
    };
  }

  return {
    isOpen: true,
    reason: 'feedback_open',
    message: '',
    settings: { enabled, startDate, endDate },
  };
};
const rateLimit = require('../middleware/rateLimit');
const loginAttemptGuard = require('../middleware/loginAttemptGuard');
const { isStrongPassword, passwordPolicyMessage } = require('../utils/passwordPolicy');
const authStudent = require('../middleware/authStudent');
const { logAuthEvent } = require('../utils/authEventLogger');
const { logStudentPortalEvent, logStudentPortalError } = require('../utils/studentPortalLogger');
const axios = require('axios');
const StudentMemorySummary = require('../models/StudentMemorySummary');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';
const SESSION_SUMMARISE_TURN_THRESHOLD = 6; // summarise after 6+ messages in a conversation

// Map/field keys cannot contain '.' or start with '$'.
const sanitizeSubjectKey = (s) => String(s || '').trim().replace(/[.$]/g, '_').slice(0, 60) || 'General';

async function triggerSessionSummarise(studentId, schoolId, messages, subject = '') {
  try {
    if (!messages || messages.length < SESSION_SUMMARISE_TURN_THRESHOLD) return;
    const turns = messages.map((m) => `${m.role === 'assistant' ? 'Tutor' : 'Student'}: ${String(m.text || '').slice(0, 300)}`).join('\n');
    const resp = await axios.post(
      `${AI_SERVICE_URL}/generate/summarize-session`,
      { conversation: turns },
      { timeout: 60000 }
    );
    const { summary = '', keyInsights = [] } = resp.data || {};
    if (!summary) return;

    const now = new Date();
    const subjectKey = sanitizeSubjectKey(subject);
    const insights = keyInsights.slice(0, 5);
    await StudentMemorySummary.findOneAndUpdate(
      { studentId, schoolId },
      {
        // Subject-scoped memory so a Physics session doesn't colour a Maths one.
        $set: {
          [`subjectSummaries.${subjectKey}.summary`]: summary,
          [`subjectSummaries.${subjectKey}.lastSummarizedAt`]: now,
          summary,                 // keep the legacy field roughly current too
          lastSummarizedAt: now,
        },
        $addToSet: {
          [`subjectSummaries.${subjectKey}.keyInsights`]: { $each: insights },
          keyInsights: { $each: insights },
        },
        $inc: {
          [`subjectSummaries.${subjectKey}.sessionCount`]: 1,
          sessionCount: 1,
        },
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  } catch {
    // Non-critical — summarisation failure must not break conversation save
  }
}

// Register Student
router.post('/register', adminAuth, async (req, res) => {
  // #swagger.tags = ['Students']
  const {
    name,
    schoolId,
    grade,
    section,
    roll,
    gender,
    dob,
    admissionDate,
    admissionNumber,
    admissionType,
    academicYear,
    serialNo,
    status,
    mobile,
    email,
    address,
    permanentAddress,
    pinCode,
    profilePic,
    birthPlace,
    bloodGroup,
    caste,
    fatherName,
    fatherPhone,
    fatherOccupation,
    motherName,
    motherPhone,
    motherOccupation,
    guardianName,
    guardianPhone,
    guardianEmail,
    guardianRelation,
    nationality,
    religion,
    category,
    knownHealthIssues,
    allergies,
    immunizationStatus,
    learningDisabilities,
    aadharNumber,
    birthCertificateNo,
    hasPreviousSchool,
    previousSchoolName,
    previousClass,
    previousPercentage,
    transferCertificateNo,
    transferCertificateDate,
    reasonForLeaving,
    applicationId,
    applicationDate,
    approvalStatus,
    remarks,
    documents,
    password: requestedPassword
  } = req.body;

  const sanitizeDocuments = (list) => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((d) => d && typeof d === 'object' && typeof d.url === 'string' && /^https?:\/\//i.test(d.url))
      .slice(0, 20)
      .map((d) => ({
        type: String(d.type || 'other').slice(0, 40),
        label: String(d.label || d.type || 'Document').slice(0, 120),
        url: d.url,
        fileName: String(d.fileName || '').slice(0, 200),
      }));
  };

  const sanitizeProfilePic = (value) => {
    if (typeof value !== 'string') return '';
    return /^(https?:\/\/|data:image\/)/i.test(value) ? value : '';
  };

  try {
    const resolvedSchoolId = req.admin?.schoolId || schoolId || null;
    const resolvedCampusId = req.campusId || req.admin?.campusId || req.body?.campusId || null;

    if (!resolvedSchoolId) {
      return res.status(400).json({ error: 'schoolId is required to generate student ID' });
    }

    const resolvedAdmissionDate = resolveAdmissionDate(admissionDate) || undefined;
    const admissionYear = resolveAdmissionYear(resolvedAdmissionDate || admissionDate);

    // Session code for the login id: active academic year, not the calendar date.
    let sessionYearDoc = null;
    const bodyAcademicYearId = req.body?.academicYearId;
    if (bodyAcademicYearId && mongoose.isValidObjectId(bodyAcademicYearId)) {
      sessionYearDoc = await AcademicYear.findOne({ _id: bodyAcademicYearId, schoolId: resolvedSchoolId }).lean();
    }
    if (!sessionYearDoc && academicYear) {
      sessionYearDoc = await AcademicYear.findOne({ schoolId: resolvedSchoolId, name: academicYear }).lean();
    }
    if (!sessionYearDoc) {
      sessionYearDoc = await AcademicYear.findOne({ schoolId: resolvedSchoolId, isActive: true }).lean();
    }
    const sessionCode = deriveSessionCode(sessionYearDoc, admissionYear);

    let password = requestedPassword;
    if (password) {
      if (!isStrongPassword(password)) {
        return res.status(400).json({ error: passwordPolicyMessage });
      }
    } else {
      password = generatePassword();
    }

    const resolvedName = name || 'Student';
    const resolvedGrade = grade || '';
    const resolvedSection = section || '';
    const resolvedGender = (gender || 'male').toLowerCase();
    const resolvedMobile = mobile || '';
    const resolvedEmail = email || '';

    const prefix = resolveStudentPrefix({
      adminUsername: req.admin?.username,
      sessionCode,
    });
    const studentCode = await getNextStudentUsername({
      schoolId: resolvedSchoolId,
      campusId: resolvedCampusId,
      prefix,
    });

    // Roll: unique per class + section. An explicitly supplied roll is honoured
    // only if it's still free — otherwise it's bumped to the next open number so
    // a manual entry can't collide with an existing student (or with one that's
    // about to be bulk-imported).
    let resolvedRoll;
    if (resolvedGrade) {
      const rollAlloc = await buildRollAllocator({
        schoolId: resolvedSchoolId,
        campusId: resolvedCampusId,
        grade: resolvedGrade,
        section: resolvedSection,
      });
      resolvedRoll = rollAlloc.claim(roll).roll;
    } else {
      resolvedRoll = roll ? Number(roll) || undefined : undefined;
    }
    const resolvedAdmissionNumber = admissionNumber
      || await getNextAdmissionNumber({
        schoolId: resolvedSchoolId,
        campusId: resolvedCampusId,
        admissionYear,
      });
    const resolvedApplicationId = applicationId
      || await getNextApplicationId({
        schoolId: resolvedSchoolId,
        campusId: resolvedCampusId,
        admissionYear,
      });
    const resolvedApplicationDate = applicationDate || new Date().toISOString().slice(0, 10);

    const payload = {
      username: studentCode,
      password,
      initialPassword: password,
      schoolId: resolvedSchoolId,
      campusId: resolvedCampusId,
      campusName: req.isSuperAdmin ? req.body?.campusName : req.admin?.campusName,
      campusType: req.isSuperAdmin ? req.body?.campusType : req.admin?.campusType,
      name: resolvedName,
      grade: resolvedGrade,
      section: resolvedSection,
      roll: resolvedRoll,
      gender: resolvedGender,
      dob,
      admissionDate: resolvedAdmissionDate,
      admissionNumber: resolvedAdmissionNumber || '',
      admissionType: admissionType || 'New Admission',
      academicYear: academicYear || '',
      serialNo: serialNo || '',
      status: status || 'Active',
      mobile: resolvedMobile,
      email: resolvedEmail,
      address: address || '',
      permanentAddress: permanentAddress || '',
      pinCode: pinCode || '',
      profilePic: sanitizeProfilePic(profilePic),
      birthPlace: birthPlace || '',
      bloodGroup: bloodGroup || '',
      caste: caste || '',
      fatherName: fatherName || '',
      fatherPhone: fatherPhone || '',
      fatherOccupation: fatherOccupation || '',
      motherName: motherName || '',
      motherPhone: motherPhone || '',
      motherOccupation: motherOccupation || '',
      guardianName: guardianName || '',
      guardianPhone: guardianPhone || '',
      guardianEmail: guardianEmail || '',
      guardianRelation: guardianRelation || '',
      nationality: nationality || '',
      religion: religion || '',
      category: category || '',
      knownHealthIssues: knownHealthIssues || '',
      allergies: allergies || '',
      immunizationStatus: immunizationStatus || '',
      learningDisabilities: learningDisabilities || '',
      aadharNumber: aadharNumber || '',
      birthCertificateNo: birthCertificateNo || '',
      hasPreviousSchool: hasPreviousSchool || '',
      previousSchoolName: previousSchoolName || '',
      previousClass: previousClass || '',
      previousPercentage: previousPercentage || '',
      transferCertificateNo: transferCertificateNo || '',
      transferCertificateDate: transferCertificateDate || '',
      reasonForLeaving: reasonForLeaving || '',
      applicationId: resolvedApplicationId,
      applicationDate: resolvedApplicationDate,
      approvalStatus: approvalStatus || 'Approved',
      remarks: remarks || '',
      documents: sanitizeDocuments(documents),
      studentCode,
    };

    const studentUser = await StudentUser.create(payload);

    let parentCredentials = null;
    const parentName =
      guardianName ||
      fatherName ||
      motherName ||
      (resolvedName ? `Parent of ${resolvedName}` : '');
    const parentMobile = guardianPhone || fatherPhone || motherPhone || '';
    const parentEmail = guardianEmail || '';

    // The guardian's relationship + occupation come from whichever parent the
    // admin picked as the guardian in the enrolment form, so the /admin/parents
    // record isn't left as a generic "Parent" with no occupation.
    const { relationship: guardianRelationship, occupation: guardianOccupation } = deriveGuardianMeta({
      guardianName,
      guardianRelation,
      fatherName,
      fatherOccupation,
      motherName,
      motherOccupation,
    });

    if (parentName && (parentMobile || parentEmail)) {
      let parentUser = null;
      const parentLookupFilter = ParentUser.buildContactLookupFilter({
        email: parentEmail,
        mobile: parentMobile,
      });
      if (parentLookupFilter) {
        parentUser = await ParentUser.findOne({
          schoolId: resolvedSchoolId,
          ...parentLookupFilter,
        });
      }
      if (!parentUser) {
        const legacyPlainFilter = {
          schoolId: resolvedSchoolId,
          $or: [
            parentEmail ? { email: parentEmail } : null,
            parentMobile ? { mobile: parentMobile } : null,
          ].filter(Boolean),
        };
        if (legacyPlainFilter.$or.length) {
          parentUser = await ParentUser.findOne(legacyPlainFilter);
        }
      }
      if (!parentUser) {
        const parentPrefix = resolveParentPrefix({
          adminUsername: req.admin?.username,
          sessionCode,
        });
        const parentUsername = await getNextParentUsername({
          schoolId: resolvedSchoolId,
          campusId: resolvedCampusId,
          prefix: parentPrefix,
        });
        const parentPassword = generatePassword();
        parentUser = await ParentUser.create({
          username: parentUsername,
          password: parentPassword,
          initialPassword: parentPassword,
          schoolId: resolvedSchoolId,
          campusId: resolvedCampusId,
          name: parentName,
          mobile: parentMobile,
          email: parentEmail,
          relationship: guardianRelationship,
          occupation: guardianOccupation,
          childrenIds: [studentUser._id],
          children: [resolvedName],
          grade: [resolvedGrade],
        });
        parentCredentials = {
          userId: parentUser.username,
          password: parentPassword,
        };
      } else {
        const existingIds = new Set(
          (parentUser.childrenIds || []).map((id) => String(id))
        );
        if (!existingIds.has(String(studentUser._id))) {
          parentUser.childrenIds = [...(parentUser.childrenIds || []), studentUser._id];
        }
        const existingChildren = new Set(parentUser.children || []);
        if (resolvedName && !existingChildren.has(resolvedName)) {
          parentUser.children = [...(parentUser.children || []), resolvedName];
        }
        const existingGrades = new Set(parentUser.grade || []);
        if (resolvedGrade && !existingGrades.has(resolvedGrade)) {
          parentUser.grade = [...(parentUser.grade || []), resolvedGrade];
        }
        // Backfill relationship / occupation if the linked parent doesn't have
        // them yet — don't clobber values an admin may have set on purpose.
        if (guardianRelationship && (!parentUser.relationship || parentUser.relationship === 'Parent')) {
          parentUser.relationship = guardianRelationship;
        }
        if (guardianOccupation && !String(parentUser.occupation || '').trim()) {
          parentUser.occupation = guardianOccupation;
        }
        await parentUser.save();
      }
    }

    // Best-effort: bill the student against whatever active fee structure
    // matches their class this year, same as the admin's manual "assign"
    // flow — never blocks registration if no structure exists yet.
    autoAssignFeeStructure({
      studentId: studentUser._id,
      schoolId: resolvedSchoolId,
      campusId: resolvedCampusId,
      grade: resolvedGrade,
      section: resolvedSection,
    }).catch(() => {});

    res.status(201).json({
      message: 'Student registered successfully',
      username: payload.username,
      studentCode,
      password,
      userId: studentUser._id,
      roll: resolvedRoll,
      admissionNumber: resolvedAdmissionNumber,
      applicationId: resolvedApplicationId,
      parentCredentials,
    });
    logAuthEvent(req, {
      action: 'register',
      outcome: 'success',
      userType: 'student',
      identifier: payload.username || studentCode,
      userId: studentUser._id,
      schoolId: resolvedSchoolId,
      campusId: resolvedCampusId,
    });
  } catch (err) {
    logAuthEvent(req, {
      action: 'register',
      outcome: 'failure',
      userType: 'student',
      identifier: req.body?.studentCode || req.body?.username || req.body?.name,
      schoolId: req.schoolId || req.body?.schoolId,
      campusId: req.campusId || req.body?.campusId,
      reason: err.message,
      statusCode: 400,
    });
    (req.log || logger).error({ err }, 'Student register error');
    res.status(400).json({ error: err.message });
  }
});

// Login Student
router.post('/login', rateLimit({ windowMs: 60 * 1000, max: 20, keyGenerator: rateLimit.loginKeyGenerator, skipSuccessfulRequests: true }), loginAttemptGuard, async (req, res) => {
  // #swagger.tags = ['Students']
  const rawUsername = req.body?.username;
  const rawStudentId = req.body?.studentId;
  const rawId = req.body?.id;
  const rawPassword = req.body?.password;
  if (
    (rawUsername !== undefined && typeof rawUsername !== 'string')
    || (rawStudentId !== undefined && typeof rawStudentId !== 'string')
    || (rawId !== undefined && typeof rawId !== 'string')
    || typeof rawPassword !== 'string'
  ) {
    return res.status(400).json({ error: 'Student ID and password must be valid text values' });
  }
  const identifier = (rawUsername || rawStudentId || rawId || '').trim();
  const password = rawPassword;

  try {
    if (!identifier || !password) {
      return res.status(400).json({ error: 'Student ID and password are required' });
    }
    const user = await StudentUser.findOne({
      $or: [{ username: identifier }, { studentCode: identifier }],
    });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      logAuthEvent(req, {
        action: 'login',
        outcome: 'failure',
        userType: 'student',
        identifier,
        reason: 'Invalid credentials',
        statusCode: 401,
      });
      return res.status(401).json({ error: 'Invalid credentials' });
    }
    // Archived, Left and Expelled students are blocked from signing in.
    const leftSchool = isLoginBlockedStudentStatus(user.status);
    if (user.isArchived || leftSchool) {
      logAuthEvent(req, {
        action: 'login',
        outcome: 'failure',
        userType: 'student',
        identifier,
        userId: user._id,
        schoolId: user.schoolId,
        campusId: user.campusId,
        reason: leftSchool ? `Student status ${user.status}` : 'Account archived',
        statusCode: 403,
      });
      return res.status(403).json({ error: STUDENT_BLOCKED_MESSAGE, code: 'ACCOUNT_BLOCKED' });
    }
    if (!user.campusId) {
      logAuthEvent(req, {
        action: 'login',
        outcome: 'failure',
        userType: 'student',
        identifier,
        userId: user._id,
        schoolId: user.schoolId,
        reason: 'campusId missing',
        statusCode: 400,
      });
      return res.status(400).json({ error: 'campusId is required for this account' });
    }
    if (!user.lastLoginAt) {
      logAuthEvent(req, {
        action: 'login.first_login_required',
        outcome: 'success',
        userType: 'student',
        identifier,
        userId: user._id,
        schoolId: user.schoolId,
        campusId: user.campusId,
      });
      return res.json({ requiresPasswordReset: true, username: user.username || user.studentCode });
    }
    if (!user.studentCode) {
      user.studentCode = user.username;
      await user.save();
    }

    const token = jwt.sign(
      {
        id: user._id,
        userType: 'student',
        organizationId: user.organizationId || req.organizationId || null,
        schoolId: user.schoolId || null,
        campusId: user.campusId || null,
      },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    );

    logAuthEvent(req, {
      action: 'login',
      outcome: 'success',
      userType: 'student',
      identifier,
      userId: user._id,
      schoolId: user.schoolId,
      campusId: user.campusId,
    });

    res.json({ token });
  } catch (err) {
    logAuthEvent(req, {
      action: 'login',
      outcome: 'failure',
      userType: 'student',
      identifier,
      reason: err.message,
      statusCode: 400,
    });
    res.status(400).json({ error: err.message });
  }
});

router.post('/reset-first-password', rateLimit({ windowMs: 60 * 1000, max: 20, keyGenerator: rateLimit.loginKeyGenerator, skipSuccessfulRequests: true }), async (req, res) => {
  // #swagger.tags = ['Students']
  const { username, newPassword } = req.body || {};
  try {
    if (!username || !String(username).trim()) {
      return res.status(400).json({ error: 'Username is required' });
    }
    if (!newPassword || !String(newPassword).trim()) {
      return res.status(400).json({ error: 'New password is required' });
    }
    if (!isStrongPassword(newPassword)) {
      return res.status(400).json({ error: passwordPolicyMessage });
    }

    const user = await StudentUser.findOne({
      $or: [
        { username: String(username).trim() },
        { studentCode: String(username).trim() },
      ],
    });
    if (!user) {
      return res.status(404).json({ error: 'Student not found' });
    }
    if (user.lastLoginAt) {
      return res.status(400).json({ error: 'Password reset already completed' });
    }

    user.password = String(newPassword);
    user.initialPassword = "";
    user.lastLoginAt = new Date();
    if (!user.studentCode) {
      user.studentCode = user.username;
    }
    await user.save();
    logAuthEvent(req, {
      action: 'reset_first_password',
      outcome: 'success',
      userType: 'student',
      identifier: user.username || user.studentCode || username,
      userId: user._id,
      schoolId: user.schoolId,
      campusId: user.campusId,
    });
    res.json({ message: 'Password reset successful' });
  } catch (err) {
    logAuthEvent(req, {
      action: 'reset_first_password',
      outcome: 'failure',
      userType: 'student',
      identifier: username,
      reason: err.message,
      statusCode: 400,
    });
    res.status(400).json({ error: err.message });
  }
});

// Test endpoint to check if any students exist
router.get('/test/list', adminAuth, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    const filter = req.schoolId ? { schoolId: req.schoolId } : {};
    if (req.campusId) {
      filter.campusId = req.campusId;
    }
    const students = await StudentUser.find(filter).select('username name grade section').limit(5).lean();
    res.json({
      total: await StudentUser.countDocuments(filter),
      sample: students
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Get Student Profile
router.get('/profile', authStudent, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    (req.log || logger).info({ userId: req.user?.id, userType: req.userType }, 'Student profile request received');
    const student = await StudentUser.findById(req.user.id)
      .select('-password')
      .populate('schoolId', 'name code address logo')
      .lean();
    (req.log || logger).info({ found: Boolean(student) }, 'Student profile lookup completed');

    if (!student) {
      (req.log || logger).warn({ userId: req.user?.id }, 'Student profile not found in database');
      return res.status(404).json({ error: 'Student not found' });
    }

    const schoolInfo = extractSchoolInfo(student.schoolId);
    const response = {
      ...student,
      schoolId: schoolInfo?.id || student.schoolId || null,
      schoolInfo,
      schoolName: schoolInfo?.name || '',
      schoolAddress: schoolInfo?.address || '',
      schoolLogo: schoolInfo?.logo || null,
      profilePic: resolveProfilePhoto(student),
      avatar: resolveProfilePhoto(student),
    };
    (req.log || logger).info({ userId: req.user?.id }, 'Student profile response sent');
    res.json(response);
  } catch (err) {
    (req.log || logger).error({ err, userId: req.user?.id }, 'Get profile error');
    res.status(400).json({ error: err.message });
  }
});

// Get achievements for logged-in student
router.get('/achievements', authStudent, async (req, res) => {
  try {
    const student = await StudentUser.findById(req.user.id)
      .select('name grade section academicYear schoolId achievements')
      .lean();

    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    const schoolId = student.schoolId || req.schoolId || req.user?.schoolId;
    // Session (academic year) + the class the student was in, for each achievement — like the Results page
    const [years, promotions] = await Promise.all([
      AcademicYear.find({ schoolId }).select('name startDate endDate isActive').lean(),
      PromotionHistory.find({ schoolId, studentIds: student._id })
        .select('fromClass fromAcademicYear toClass toAcademicYear').lean(),
    ]);
    const activeYear = years.find((y) => y.isActive);
    const activeSession = activeYear?.name || student.academicYear || '';
    const classBySession = new Map();
    promotions.forEach((p) => {
      if (p.fromAcademicYear && p.fromClass) classBySession.set(String(p.fromAcademicYear), p.fromClass);
      if (p.toAcademicYear && p.toClass) classBySession.set(String(p.toAcademicYear), p.toClass);
    });
    if (activeSession) classBySession.set(activeSession, student.grade || classBySession.get(activeSession) || '');
    const sessionForDate = (value) => {
      const d = new Date(value || 0);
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

    res.json({
      student: {
        id: student._id,
        name: student.name || '',
        grade: student.grade || '',
        section: student.section || '',
      },
      achievements,
      academicContext: {
        activeSession,
        className: student.grade || '',
        history: promotions.flatMap((p) => [
          { session: p.fromAcademicYear, className: p.fromClass },
          { session: p.toAcademicYear, className: p.toClass },
        ]),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Unable to load achievements' });
  }
});

// Health profile, daily teacher check-ins, and observations shared with family.
router.get('/health', authStudent, async (req, res) => {
  try {
    const schoolId = req.schoolId || req.user.schoolId;
    const student = await StudentUser.findOne({ _id: req.user.id, schoolId })
      .select('name grade section dob bloodGroup knownHealthIssues allergies immunizationStatus')
      .lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });

    const studentScope = { schoolId, studentId: req.user.id };
    const [observations, healthRecords] = await Promise.all([
      StudentObservation.find({ ...studentScope, source: 'teacher', parentNotification: true })
        .sort({ recordedAt: -1 })
        .limit(30)
        .populate('teacherId', 'name')
        .lean(),
      StudentHealthLog.find(studentScope)
        .select('date teacherId overallStatus issueToday issueTag mood behavior notes')
        .sort({ date: -1 })
        .populate('teacherId', 'name')
        .lean(),
    ]);

    return res.json({
      profile: {
        name: student.name || 'Student',
        grade: student.grade || '',
        section: student.section || '',
        dob: student.dob || '',
        bloodGroup: student.bloodGroup || '',
        knownHealthIssues: student.knownHealthIssues || '',
        allergies: student.allergies || '',
        immunizationStatus: student.immunizationStatus || '',
      },
      healthRecords: healthRecords.map((record) => ({
        id: record._id,
        date: record.date,
        teacherName: record.teacherId?.name || 'Teacher',
        overallStatus: record.overallStatus,
        issueToday: record.issueToday,
        issueTag: record.issueTag,
        mood: record.mood,
        behavior: record.behavior,
        notes: record.notes,
      })),
      observations: observations.map((item) => ({
        id: item._id,
        recordedAt: item.recordedAt,
        healthObservations: item.healthObservations || {},
        additionalNotes: item.additionalNotes || '',
        urgencyLevel: item.urgencyLevel || 'normal',
        followUpRequired: Boolean(item.followUpRequired),
        teacherName: item.teacherId?.name || 'Teacher',
      })),
    });
  } catch (err) {
    (req.log || logger).error({ err }, 'Student health fetch error');
    return res.status(500).json({ error: err.message || 'Unable to load health information' });
  }
});

router.get('/wellbeing', authStudent, async (req, res) => {
  try {
    const schoolId = req.schoolId || req.user.schoolId;
    const assessment = await Wellbeing.findOne({
      schoolId,
      student: req.user.id,
    }).lean();
    return res.json({ assessment: assessment || null });
  } catch (err) {
    (req.log || logger).error({ err }, 'Student wellbeing fetch error');
    return res.status(500).json({ error: err.message || 'Unable to load wellbeing information' });
  }
});

router.get('/complaints', authStudent, async (req, res) => {
  try {
    const student = await StudentUser.findById(req.user.id).select('schoolId').lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });
    const complaints = await SupportRequest.find({
      schoolId: student.schoolId,
      supportType: 'complaint',
      createdByRole: 'student',
      'requestDetails.studentId': String(req.user.id),
    })
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ complaints: complaints.map(formatStudentComplaint) });
  } catch (err) {
    (req.log || logger).error({ err }, 'Student complaints fetch error');
    return res.status(500).json({ error: err.message || 'Unable to load complaints' });
  }
});

router.post('/complaints', authStudent, async (req, res) => {
  try {
    const { title, description, category, priority } = req.body || {};
    if (!String(title || '').trim() || !String(description || '').trim()) {
      return res.status(400).json({ error: 'Title and description are required' });
    }
    const student = await StudentUser.findById(req.user.id)
      .select('name email mobile schoolId campusId grade section')
      .lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });

    const priorityValue = String(priority || '').toLowerCase();
    const normalizedPriority = ['low', 'medium', 'high', 'critical'].includes(priorityValue)
      ? priorityValue
      : 'medium';
    const academic = String(category || '').toLowerCase().includes('academic');
    const teacher = academic ? await findStudentClassTeacher(student) : null;
    const ticket = await SupportRequest.create({
      ticketNumber: `STU-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
      supportType: 'complaint',
      category: String(category || 'General').trim(),
      subject: String(title).trim(),
      message: String(description).trim(),
      priority: normalizedPriority,
      status: 'open',
      owner: teacher?.name || 'School Admin',
      schoolId: student.schoolId,
      targetRole: teacher ? 'teacher' : 'admin',
      targetEmail: teacher?.email || undefined,
      contactEmail: student.email || undefined,
      contactPhone: student.mobile || undefined,
      createdByName: student.name || 'Student',
      createdByRole: 'student',
      requestDetails: {
        studentId: String(student._id),
        studentName: student.name || '',
        studentGrade: student.grade || '',
        studentSection: student.section || '',
        assignedTo: teacher ? 'Class Teacher' : 'School Admin',
        teacherId: teacher?._id,
        teacherName: teacher?.name || '',
      },
      auditTrail: [{
        status: 'open',
        note: 'Complaint submitted by student',
        changedByName: student.name || 'Student',
      }],
    });
    return res.status(201).json(formatStudentComplaint(ticket));
  } catch (err) {
    (req.log || logger).error({ err }, 'Student complaint creation error');
    return res.status(500).json({ error: err.message || 'Unable to submit complaint' });
  }
});

// Get class teacher for logged-in student
router.get('/class-teacher', authStudent, studentDashboardCache.cache, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    const escapeRegex = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const schoolId = req.schoolId || null;
    const campusId = req.campusId || null;
    const studentId = req.user?.id;
    if (!schoolId || !studentId) {
      return res.status(400).json({ error: 'schoolId and studentId are required' });
    }
    logStudentPortalEvent(req, {
      feature: 'dashboard',
      action: 'class_teacher.fetch',
      targetType: 'student',
      targetId: studentId,
    });

    const student = await StudentUser.findById(studentId)
      .select('grade class className section sectionName')
      .lean();
    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'dashboard',
        action: 'class_teacher.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: studentId,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    const rawClassName = String(
      student.class ||
      student.className ||
      student.grade ||
      ''
    ).trim();
    const classNameCandidates = new Set();
    if (rawClassName) {
      classNameCandidates.add(rawClassName);
      if (/^\d+$/i.test(rawClassName)) classNameCandidates.add(`Class ${rawClassName}`);
      if (/^class\s+/i.test(rawClassName)) classNameCandidates.add(rawClassName.replace(/^class\s+/i, '').trim());
    }

    let classDocs = [];
    if (classNameCandidates.size) {
      const classRegex = Array.from(classNameCandidates)
        .map((name) => String(name || '').trim())
        .filter(Boolean)
        .map((name) => new RegExp(`^${escapeRegex(name)}$`, 'i'));
      const classBaseFilter = {
        schoolId,
        ...(classRegex.length ? { name: { $in: classRegex } } : {}),
      };
      classDocs = await ClassModel.find({
        ...classBaseFilter,
        ...(campusId ? { campusId } : {}),
      }).select('_id name').sort({ updatedAt: -1 }).lean();
      // Fallback for legacy records that may not carry campusId.
      if (!classDocs.length && campusId) {
        classDocs = await ClassModel.find(classBaseFilter).select('_id name').sort({ updatedAt: -1 }).lean();
      }
    }

    if (!classDocs.length) {
      logStudentPortalEvent(req, {
        feature: 'dashboard',
        action: 'class_teacher.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'teacher',
        targetId: null,
        hasTeacher: false,
      });
      return res.json({ teacher: null });
    }

    const sectionName = String(student.section || student.sectionName || '').trim();
    let sectionDocs = [];
    if (sectionName) {
      const classIds = classDocs.map((item) => item._id);
      const sectionBaseFilter = {
        schoolId,
        classId: { $in: classIds },
        name: new RegExp(`^${escapeRegex(sectionName)}$`, 'i'),
      };
      sectionDocs = await Section.find({
        ...sectionBaseFilter,
        ...(campusId ? { campusId } : {}),
      }).select('_id name classId').sort({ updatedAt: -1 }).lean();
      // Fallback for legacy records that may not carry campusId.
      if (!sectionDocs.length && campusId) {
        sectionDocs = await Section.find(sectionBaseFilter).select('_id name classId').sort({ updatedAt: -1 }).lean();
      }
    }

    if (!sectionDocs.length) {
      logStudentPortalEvent(req, {
        feature: 'dashboard',
        action: 'class_teacher.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'teacher',
        targetId: null,
        hasTeacher: false,
      });
      return res.json({ teacher: null });
    }

    const allocationBaseFilter = {
      schoolId,
      classId: { $in: classDocs.map((item) => item._id) },
      sectionId: { $in: sectionDocs.map((item) => item._id) },
      isClassTeacher: true,
    };
    let allocation = await TeacherAllocation.findOne({
      ...allocationBaseFilter,
      ...(campusId ? { campusId } : {}),
    })
      .populate('teacherId', 'name email mobile profilePic')
      .populate('subjectId', 'name')
      .sort({ updatedAt: -1 })
      .lean();
    // Fallback for legacy records that may not carry campusId.
    if (!allocation && campusId) {
      allocation = await TeacherAllocation.findOne(allocationBaseFilter)
        .populate('teacherId', 'name email mobile profilePic')
        .populate('subjectId', 'name')
        .sort({ updatedAt: -1 })
        .lean();
    }

    if (!allocation?.teacherId) {
      logStudentPortalEvent(req, {
        feature: 'dashboard',
        action: 'class_teacher.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'teacher',
        targetId: null,
        hasTeacher: false,
      });
      return res.json({ teacher: null });
    }

    const classDoc = classDocs.find((item) => String(item._id) === String(allocation.classId)) || classDocs[0] || null;
    const sectionDoc = sectionDocs.find((item) => String(item._id) === String(allocation.sectionId)) || sectionDocs[0] || null;

    res.json({
      teacher: {
        id: allocation.teacherId._id,
        name: allocation.teacherId.name || '',
        email: allocation.teacherId.email || '',
        mobile: allocation.teacherId.mobile || '',
        profilePic: allocation.teacherId.profilePic || '',
        subject: allocation.subjectId?.name || '',
        className: classDoc.name || '',
        sectionName: sectionDoc.name || '',
      },
    });
    logStudentPortalEvent(req, {
      feature: 'dashboard',
      action: 'class_teacher.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'teacher',
      targetId: allocation.teacherId._id,
      hasTeacher: true,
      subjectName: allocation.subjectId?.name || '',
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'dashboard',
      action: 'class_teacher.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// Get Student Dashboard Data (stats, courses, etc.)
router.get('/dashboard', authStudent, studentDashboardCache.cache, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'dashboard',
      action: 'dashboard.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    // Use aggregation to compute attendance stats and slice recent records without
    // loading the full embedded attendance/achievements arrays into Node memory.
    const [studentAgg] = await StudentUser.aggregate([
      { $match: { _id: new mongoose.Types.ObjectId(req.user.id) } },
      {
        $project: {
          name: 1, username: 1, email: 1, mobile: 1, grade: 1, section: 1, roll: 1,
          academicYear: 1, profilePic: 1, campusName: 1, campusType: 1, campusId: 1, schoolId: 1,
          onboardingCompleted: 1, learningPreferences: 1,
          totalAttendance: { $size: { $ifNull: ['$attendance', []] } },
          presentDays: {
            $size: {
              $filter: {
                input: { $ifNull: ['$attendance', []] },
                as: 'a',
                cond: { $eq: ['$$a.status', 'present'] },
              },
            },
          },
          totalAchievements: { $size: { $ifNull: ['$achievements', []] } },
          recentAttendance: { $slice: ['$attendance', -10] },
        },
      },
    ]);

    // Populate + the attendance-date read are independent — run them together.
    const [student, attendanceDoc] = studentAgg
      ? await Promise.all([
          StudentUser.populate(studentAgg, { path: 'schoolId', select: 'name code address logo' }),
          StudentUser.findById(req.user.id).select('attendance.date attendance.status').lean(),
        ])
      : [null, null];

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'dashboard',
        action: 'dashboard.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    // Attendance over the active session (school days, not just marked days) —
    // same calculation the parent dashboard uses.
    const schoolInfo = extractSchoolInfo(student.schoolId);
    // Principal's name for document headers (exam routine PDFs, etc.) — same
    // school-wide-with-campus-override lookup used for report card signatories.
    // NOTE: student.schoolId was replaced by the populated School doc above —
    // use schoolInfo.id (the raw ObjectId) here, not student.schoolId itself.
    const principalFilter = student.campusId
      ? {
          schoolId: schoolInfo?.id,
          $or: [{ campusId: student.campusId }, { campusId: null }, { campusId: { $exists: false } }],
        }
      : { schoolId: schoolInfo?.id };
    const [sessionAttendance, principal, coverAdmin] = await Promise.all([
      computeSessionAttendance({
        attendance: attendanceDoc?.attendance || [],
        schoolId: student.schoolId?._id || student.schoolId,
        campusId: student.campusId || null,
      }),
      schoolInfo?.id
        ? Principal.findOne(principalFilter)
            .sort({ updatedAt: -1, createdAt: -1 })
            .select('name')
            .lean()
        : null,
      // School cover photo (set by the admin on the settings page) for the hero card.
      schoolInfo?.id
        ? Admin.findOne({ schoolId: schoolInfo.id, coverImage: { $nin: [null, ''] } }).select('coverImage').lean()
        : null,
    ]);
    const totalAttendance = sessionAttendance.schoolDays;
    const presentDays = sessionAttendance.presentDays;
    const attendancePercentage = sessionAttendance.percentage;
    const totalAchievements = student.totalAchievements || 0;

    const resolvedGrade = student.grade || '';
    const resolvedSection = student.section || '';
    const resolvedRoll = student.roll || '';

    const courseInfo = null;


    const dashboardData = {
      profile: {
        name: student.name,
        username: student.username,
        email: student.email,
        mobile: student.mobile,
        grade: resolvedGrade,
        section: resolvedSection,
        roll: resolvedRoll,
        className: resolvedGrade,
        sectionName: resolvedSection,
        rollNumber: resolvedRoll,
        academicYear: student.academicYear || '',
        profilePic: resolveProfilePhoto(student),
        avatar: resolveProfilePhoto(student),
        campusName: student.campusName || '',
        campusType: student.campusType || '',
        school: schoolInfo,
        schoolName: schoolInfo?.name || '',
        schoolAddress: schoolInfo?.address || '',
        schoolLogo: schoolInfo?.logo || null,
        schoolCoverImage: coverAdmin?.coverImage || '',
        principalName: String(principal?.name || '').trim(),
        onboardingCompleted: student.onboardingCompleted || false,
        learningPreferences: student.learningPreferences || { subjects: [], learningStyle: '' },
      },
      stats: {
        attendancePercentage,
        totalClasses: totalAttendance,
        presentDays,
        absentDays: totalAttendance - presentDays,
        attendanceSession: sessionAttendance,
        activeCourses: courseInfo ? 1 : 0,
        achievements: totalAchievements,
        studyHours: 0, // Can be enhanced later
        overallProgress: attendancePercentage, // Use attendance as proxy for now
      },
      course: courseInfo,
      recentAttendance: student.recentAttendance || [],
      school: schoolInfo,
    };

    res.json(dashboardData);
    logStudentPortalEvent(req, {
      feature: 'dashboard',
      action: 'dashboard.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      attendancePercentage,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'dashboard',
      action: 'dashboard.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Dashboard data error');
    res.status(400).json({ error: err.message });
  }
});

// Student Journal - List entries
router.get('/journal', authStudent, async (req, res) => {
  // #swagger.tags = ['Student Journal']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const [entries, activeYear] = await Promise.all([
      StudentJournalEntry.find({
        studentId: req.user.id,
        schoolId: req.schoolId,
        campusId: req.campusId,
      })
        .sort({ updatedAt: -1 })
        .lean(),
      // The diary index lists the months of the current session (start → today).
      AcademicYear.findOne({ schoolId: req.schoolId, isActive: true }).select('name startDate endDate').lean(),
    ]);
    const session = activeYear
      ? { name: activeYear.name, startDate: activeYear.startDate || null, endDate: activeYear.endDate || null }
      : null;
    res.json({ entries, session });
    logStudentPortalEvent(req, {
      feature: 'assignments_journal',
      action: 'journal.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: entries.length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'assignments_journal',
      action: 'journal.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// Student Journal - Create entry
router.post('/journal', authStudent, async (req, res) => {
  // #swagger.tags = ['Student Journal']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const { title, content, tags, mood } = req.body || {};
    if (!String(title || '').trim() && !String(content || '').trim()) {
      return res.status(400).json({ error: 'Title or content is required' });
    }
    const entry = await StudentJournalEntry.create({
      studentId: req.user.id,
      schoolId: req.schoolId,
      campusId: req.campusId,
      title: String(title || '').trim() || 'Untitled',
      content: content || '',
      tags: normalizeTags(tags),
      mood: String(mood || 'Neutral'),
    });
    res.status(201).json({ entry });
    logStudentPortalEvent(req, {
      feature: 'assignments_journal',
      action: 'journal.create',
      outcome: 'success',
      statusCode: 201,
      targetType: 'journal_entry',
      targetId: entry._id,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'assignments_journal',
      action: 'journal.create',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// Student Journal - Update entry
router.put('/journal/:id', authStudent, async (req, res) => {
  // #swagger.tags = ['Student Journal']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const { title, content, tags, mood } = req.body || {};
    const entry = await StudentJournalEntry.findOneAndUpdate(
      {
        _id: req.params.id,
        studentId: req.user.id,
        schoolId: req.schoolId,
        campusId: req.campusId,
      },
      {
        $set: {
          title: String(title || '').trim() || 'Untitled',
          content: content || '',
          tags: normalizeTags(tags),
          mood: String(mood || 'Neutral'),
          updatedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!entry) {
      return res.status(404).json({ error: 'Entry not found' });
    }
    res.json({ entry });
    logStudentPortalEvent(req, {
      feature: 'assignments_journal',
      action: 'journal.update',
      outcome: 'success',
      statusCode: 200,
      targetType: 'journal_entry',
      targetId: req.params.id,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'assignments_journal',
      action: 'journal.update',
      statusCode: 400,
      err,
      targetType: 'journal_entry',
      targetId: req.params.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// Student Journal - Delete entry
router.delete('/journal/:id', authStudent, async (req, res) => {
  // #swagger.tags = ['Student Journal']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const entry = await StudentJournalEntry.findOneAndDelete({
      _id: req.params.id,
      studentId: req.user.id,
      schoolId: req.schoolId,
      campusId: req.campusId,
    });
    if (!entry) {
      return res.status(404).json({ error: 'Entry not found' });
    }
    res.json({ message: 'Entry deleted' });
    logStudentPortalEvent(req, {
      feature: 'assignments_journal',
      action: 'journal.delete',
      outcome: 'success',
      statusCode: 200,
      targetType: 'journal_entry',
      targetId: req.params.id,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'assignments_journal',
      action: 'journal.delete',
      statusCode: 400,
      err,
      targetType: 'journal_entry',
      targetId: req.params.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// AI Tutor Chat History - List conversations (most recent first)
router.get('/tutor-conversations', authStudent, async (req, res) => {
  // #swagger.tags = ['AI Tutor']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const conversations = await TutorConversation.find({
      studentId: req.user.id,
      schoolId: req.schoolId,
    })
      .sort({ updatedAt: -1 })
      .limit(50)
      .lean();
    // Join in any teacher corrections of AI answers so the student sees them.
    await require('../services/tutorCorrectionService').attachCorrections(conversations, req.schoolId);
    res.json({ conversations });
    logStudentPortalEvent(req, {
      feature: 'ai_tutor',
      action: 'tutor_conversations.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: conversations.length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'ai_tutor',
      action: 'tutor_conversations.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// AI Tutor Chat History - Upsert a conversation by its client-generated id
router.put('/tutor-conversations/:clientId', authStudent, async (req, res) => {
  // #swagger.tags = ['AI Tutor']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const clientId = String(req.params.clientId || '').trim();
    if (!clientId) {
      return res.status(400).json({ error: 'clientId is required' });
    }
    const { title, subjectTitle, topicTitle, messages } = req.body || {};
    const cleanMessages = (Array.isArray(messages) ? messages : [])
      .filter((m) => m && m.id && m.role && String(m.text || '').trim())
      .map((m) => ({
        id: String(m.id),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        text: String(m.text || ''),
        error: Boolean(m.error),
      }));
    if (cleanMessages.length === 0) {
      return res.status(400).json({ error: 'messages must include at least one non-empty message' });
    }

    const conversation = await TutorConversation.findOneAndUpdate(
      {
        clientId,
        studentId: req.user.id,
        schoolId: req.schoolId,
      },
      {
        $set: {
          campusId: req.campusId,
          title: String(title || '').trim() || 'New chat',
          subjectTitle: String(subjectTitle || ''),
          topicTitle: String(topicTitle || ''),
          messages: cleanMessages,
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    // Fire-and-forget: summarise session into long-term memory when enough turns accumulate
    triggerSessionSummarise(req.user.id, req.schoolId, cleanMessages, subjectTitle).catch(() => {});

    res.json({ conversation });
    logStudentPortalEvent(req, {
      feature: 'ai_tutor',
      action: 'tutor_conversations.upsert',
      outcome: 'success',
      statusCode: 200,
      targetType: 'tutor_conversation',
      targetId: conversation._id,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'ai_tutor',
      action: 'tutor_conversations.upsert',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// AI Tutor Chat History - Delete a conversation
router.delete('/tutor-conversations/:clientId', authStudent, async (req, res) => {
  // #swagger.tags = ['AI Tutor']
  try {
    if (!req.schoolId) {
      return res.status(400).json({ error: 'schoolId is required' });
    }
    const conversation = await TutorConversation.findOneAndDelete({
      clientId: String(req.params.clientId || '').trim(),
      studentId: req.user.id,
      schoolId: req.schoolId,
    });
    if (!conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    res.json({ message: 'Conversation deleted' });
    logStudentPortalEvent(req, {
      feature: 'ai_tutor',
      action: 'tutor_conversations.delete',
      outcome: 'success',
      statusCode: 200,
      targetType: 'tutor_conversation',
      targetId: req.params.clientId,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'ai_tutor',
      action: 'tutor_conversations.delete',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(400).json({ error: err.message });
  }
});

// Get Student Attendance
router.get('/attendance', authStudent, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'attendance',
      action: 'attendance.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    const student = await StudentUser.findById(req.user.id)
      .select('attendance attendanceSummary name grade section academicYear')
      .lean();

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'attendance',
        action: 'attendance.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    const window = await resolveSessionWindow(req.schoolId, student.academicYear);
    const startDate = dayKey(window.start);
    const endDate = dayKey(window.end);
    const today = dayKey(new Date());
    const attendance = (student.attendance || [])
      .filter((record) => record.date && Number.isFinite(new Date(record.date).getTime()))
      .map((record) => ({ ...record, dateKey: dayKey(new Date(record.date)) }))
      .filter(({ dateKey }) => dateKey >= startDate && dateKey <= endDate && dateKey <= today);
    const yearSummary = (await summarizeStudentAttendance([student], { schoolId: req.schoolId, campusId: req.campusId || null, window }))
      .get(String(student._id)) || {};
    const totalClasses = yearSummary.schoolDays || 0;
    const presentDays = yearSummary.presentDays || 0;
    const absentDays = yearSummary.absentDays || 0;
    const leaveDays = attendance.filter(a => a.status === 'leave').length;
    const attendancePercentage = yearSummary.percentage ?? 0;

    res.json({
      attendance: attendance.sort((a, b) => b.dateKey.localeCompare(a.dateKey)),
      session: { name: window.name, startDate, endDate, className: student.grade || '' },
      summary: {
        totalClasses,
        presentDays,
        absentDays,
        leaveDays,
        notMarkedDays: yearSummary.notMarkedDays || 0,
        sessionName: yearSummary.sessionName || '',
        attendancePercentage
      }
    });
    logStudentPortalEvent(req, {
      feature: 'attendance',
      action: 'attendance.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: attendance.length,
      attendancePercentage,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'attendance',
      action: 'attendance.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Attendance error');
    res.status(400).json({ error: err.message });
  }
});

// Get Student Assignments
router.get('/assignments', authStudent, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'assignments',
      action: 'assignments.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    const student = await StudentUser.findById(req.user.id)
      .select('assignments name grade section')
      .lean();

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'assignments',
        action: 'assignments.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    res.json({
      assignments: student.assignments || []
    });
    logStudentPortalEvent(req, {
      feature: 'assignments',
      action: 'assignments.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: Array.isArray(student.assignments) ? student.assignments.length : 0,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'assignments',
      action: 'assignments.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Assignments error');
    res.status(400).json({ error: err.message });
  }
});

// Get Student Results
const studentResultsHandler = async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'results',
      action: 'results.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    const student = await StudentUser.findById(req.user.id)
      .select('name grade section schoolId campusId')
      .lean();

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'results',
        action: 'results.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    // Fetch exam results from ExamResult collection (only published results)
    const examResults = await ExamResult.find({
      studentId: req.user.id,
      schoolId: student.schoolId,
      published: true, // Only show published results to students
      ...(student.campusId ? { campusId: student.campusId } : {}),
    })
      .populate('examId', 'title subject date term marks')
      .sort({ createdAt: -1 })
      .lean();

    // Transform exam results
    const formattedResults = examResults.map(result => ({
      _id: result._id,
      examName: result.examId?.title || 'Exam',
      subject: result.examId?.subject || '',
      date: result.examId?.date || null,
      type: result.examId?.term || 'general',
      resultType: 'exam',
      obtainedMarks: result.marks || 0,
      totalMarks: result.examId?.marks || 100,
      percentage: result.examId?.marks ? Math.round((result.marks / result.examId.marks) * 100) : 0,
      grade: result.grade || '',
      status: result.status || 'pass',
      remarks: result.remarks || '',
      subjects: []
    }));

    // Fetch graded assignment results from StudentProgress
    const progress = await StudentProgress.findOne({
      studentId: req.user.id,
      schoolId: student.schoolId
    }).lean();

    const gradedSubmissions = (progress?.submissions || []).filter(
      sub => sub.status === 'graded'
        && sub.publishedByTeacher === true
        && sub.score !== undefined
        && sub.score !== null
    );

    let assignmentResults = [];
    if (gradedSubmissions.length > 0) {
      const assignmentIds = gradedSubmissions.map(s => s.assignmentId);
      const assignments = await Assignment.find({ _id: { $in: assignmentIds } })
        .select('title subject marks dueDate')
        .lean();
      const aMap = {};
      assignments.forEach(a => { aMap[String(a._id)] = a; });

      assignmentResults = gradedSubmissions.map(sub => {
        const a = aMap[String(sub.assignmentId)] || {};
        const total = a.marks || 100;
        const obtained = sub.score;
        return {
          _id: sub._id,
          examName: a.title || 'Assignment',
          subject: a.subject || '',
          date: sub.submittedAt || null,
          type: 'assignment',
          resultType: 'assignment',
          obtainedMarks: obtained,
          totalMarks: total,
          percentage: Math.round((obtained / total) * 100),
          grade: obtained >= total * 0.9 ? 'A+' : obtained >= total * 0.8 ? 'A' : obtained >= total * 0.7 ? 'B' : obtained >= total * 0.6 ? 'C' : obtained >= total * 0.5 ? 'D' : 'F',
          status: obtained >= total * 0.4 ? 'pass' : 'fail',
          remarks: sub.feedback || '',
          subjects: []
        };
      });
    }

    res.json({
      results: [...formattedResults, ...assignmentResults]
    });
    logStudentPortalEvent(req, {
      feature: 'results',
      action: 'results.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: formattedResults.length + assignmentResults.length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'results',
      action: 'results.fetch',
      statusCode: 400,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Results error');
    res.status(400).json({ error: err.message });
  }
};
router.get('/results', authStudent, studentResultsHandler);
// Reused by the parent portal (routes/parentResultsRoutes.js).
router.studentResultsHandler = studentResultsHandler;

// Get Student Schedule/Routine
router.get('/schedule', authStudent, studentDashboardCache.cache, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'schedule',
      action: 'schedule.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    const student = await StudentUser.findById(req.user.id)
      .select('grade section schoolId campusId academicYear')
      .lean();

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'schedule',
        action: 'schedule.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    const normalizeKey = (value) =>
      String(value || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
    const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const resolvedGrade = String(student.grade || '').trim();
    const resolvedSection = String(student.section || '').trim();

    if (!resolvedGrade) {
      logStudentPortalEvent(req, {
        feature: 'schedule',
        action: 'schedule.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'student',
        targetId: req.user?.id,
        resultCount: 0,
      });
      return res.json({ schedule: [] });
    }

    const [activeYear] = await Promise.all([
      AcademicYear.findOne({ schoolId: student.schoolId, isActive: true })
        .select('_id name')
        .lean(),
    ]);

    // Find class candidates by grade/class name (handle duplicate class names
    // across years). Matched via normalizeClassName rather than a raw regex on
    // resolvedGrade — schools store this inconsistently ("Class 8" vs "8" vs
    // "class 8"), and an exact-anchored regex silently finds nothing the moment
    // Class.name and StudentUser.grade disagree on the "Class " prefix, which
    // shows up as an empty routine for every student in that class (see the
    // same root cause already fixed for attendance/achievements in
    // utils/teacherAllocationScope.js).
    const classFilter = { schoolId: student.schoolId };
    if (student.campusId) classFilter.campusId = student.campusId;
    const normalizedResolvedGrade = normalizeClassName(resolvedGrade);
    const classCandidates = (await Class.find(classFilter).sort({ createdAt: -1 }).lean())
      .filter((doc) => normalizeClassName(doc.name) === normalizedResolvedGrade);

    let classDoc = null;
    if (Array.isArray(classCandidates) && classCandidates.length > 0) {
      // Prefer active academic year class first so promoted students don't get previous-year routine.
      if (activeYear?._id) {
        classDoc =
          classCandidates.find((doc) => String(doc.academicYearId || '') === String(activeYear._id)) ||
          null;
      }

      // Fallback to student's tagged academic year name when available.
      if (!classDoc && student.academicYear) {
        const yearDocs = await AcademicYear.find({
          _id: { $in: classCandidates.map((doc) => doc.academicYearId).filter(Boolean) },
        })
          .select('_id name')
          .lean();
        const yearNameById = new Map(
          yearDocs.map((doc) => [String(doc._id), String(doc.name || '').trim().toLowerCase()])
        );
        const studentYearKey = String(student.academicYear || '').trim().toLowerCase();
        classDoc =
          classCandidates.find(
            (doc) => yearNameById.get(String(doc.academicYearId || '')) === studentYearKey
          ) || null;
      }

      if (!classDoc) {
        classDoc = classCandidates[0];
      }
    }

    if (!classDoc) {
      logStudentPortalEvent(req, {
        feature: 'schedule',
        action: 'schedule.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'student',
        targetId: req.user?.id,
        resultCount: 0,
      });
      return res.json({ schedule: [] });
    }

    // Load timetables for class and resolve section by student credential
    const timetableBaseFilter = {
      schoolId: student.schoolId,
      classId: classDoc._id,
    };
    if (student.campusId) {
      timetableBaseFilter.campusId = student.campusId;
    }
    const preferredAcademicYearId = classDoc.academicYearId || activeYear?._id || null;
    const filters = preferredAcademicYearId
      ? [
          { ...timetableBaseFilter, academicYearId: preferredAcademicYearId },
          timetableBaseFilter,
        ]
      : [timetableBaseFilter];

    let timetables = [];
    for (const filter of filters) {
      const found = await Timetable.find(filter)
        .populate('sectionId', 'name')
        .populate('entries.subjectId', 'name')
        .populate('entries.teacherId', 'name')
        .populate({
          path: 'entries.roomId',
          model: Room,
          select: 'roomNumber label buildingId floorId',
          populate: [
            { path: 'buildingId', model: Building, select: 'name' },
            { path: 'floorId', model: Floor, select: 'name' },
          ],
        })
        .lean();
      if (Array.isArray(found) && found.length > 0) {
        timetables = found;
        break;
      }
    }

    if (!Array.isArray(timetables) || timetables.length === 0) {
      logStudentPortalEvent(req, {
        feature: 'schedule',
        action: 'schedule.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'student',
        targetId: req.user?.id,
        resultCount: 0,
      });
      return res.json({ schedule: [] });
    }

    let timetable = null;
    if (resolvedSection) {
      const normalizedSection = normalizeKey(resolvedSection);
      timetable = timetables.find((tt) => {
        const sectionName = tt?.sectionId?.name || '';
        return normalizeKey(sectionName) === normalizedSection;
      }) || null;
    }

    if (!timetable) {
      timetable = timetables.find((tt) => !tt.sectionId) || timetables[0];
    }

    if (!timetable || !Array.isArray(timetable.entries) || timetable.entries.length === 0) {
      logStudentPortalEvent(req, {
        feature: 'schedule',
        action: 'schedule.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'student',
        targetId: req.user?.id,
        resultCount: 0,
      });
      return res.json({ schedule: [] });
    }

    const resolvedSectionName = timetable?.sectionId?.name || resolvedSection || '';

    // Transform timetable entries to schedule format grouped by day
    const scheduleByDay = {};
    timetable.entries.forEach(entry => {
      if (!scheduleByDay[entry.dayOfWeek]) {
        scheduleByDay[entry.dayOfWeek] = [];
      }
      scheduleByDay[entry.dayOfWeek].push({
        time: `${entry.startTime} - ${entry.endTime}`,
        subject: entry.isBreak ? 'Break' : (entry.subjectId?.name || entry.subjectName || entry.subject || 'Subject'),
        instructor: entry.isBreak ? '-' : (entry.teacherId?.name || 'TBA'),
        room: entry.isBreak ? '' : (entry.roomId?.roomNumber || entry.room || ''),
        roomLabel: entry.isBreak ? '' : (entry.roomId?.label || ''),
        building: entry.isBreak ? '' : (entry.roomId?.buildingId?.name || ''),
        floor: entry.isBreak ? '' : (entry.roomId?.floorId?.name || ''),
        period: entry.period,
        className: classDoc.name,
        sectionName: resolvedSectionName,
        isBreak: Boolean(entry.isBreak),
      });
    });

    // Sort periods within each day
    Object.keys(scheduleByDay).forEach(day => {
      scheduleByDay[day].sort((a, b) => a.period - b.period);
    });

    res.json({
      schedule: scheduleByDay
    });
    logStudentPortalEvent(req, {
      feature: 'schedule',
      action: 'schedule.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: Object.keys(scheduleByDay).length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'schedule',
      action: 'schedule.fetch',
      statusCode: 500,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Schedule error');
    res.status(500).json({ error: err.message });
  }
});

// Teacher feedback context (subjects/teachers)
router.get('/teacher-feedback/context', authStudent, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'teacher_feedback',
      action: 'feedback_context.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    const student = await StudentUser.findById(req.user.id)
      .select('name grade section schoolId campusId')
      .lean();

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'teacher_feedback',
        action: 'feedback_context.fetch',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    const availability = await resolveTeacherFeedbackAvailability(student.schoolId);
    const { contexts } = await buildTeacherFeedbackContext(student);
    res.json({
      teachers: contexts,
      feedbackWindow: {
        isOpen: availability.isOpen,
        reason: availability.reason,
        message: availability.message,
        startDate: availability.settings.startDate,
        endDate: availability.settings.endDate,
        enabled: availability.settings.enabled,
      },
    });
    logStudentPortalEvent(req, {
      feature: 'teacher_feedback',
      action: 'feedback_context.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: contexts.length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'teacher_feedback',
      action: 'feedback_context.fetch',
      statusCode: 500,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Teacher feedback context error');
    res.status(500).json({ error: err.message });
  }
});

// Get student's previous teacher feedback
router.get('/teacher-feedback', authStudent, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'teacher_feedback',
      action: 'feedback_list.fetch',
      targetType: 'student',
      targetId: req.user?.id,
    });
    const feedbackDocs = await TeacherFeedback.find({ studentId: req.user.id, respondentType: { $ne: 'parent' } })
      .sort({ createdAt: -1 })
      .lean();

    const formatted = feedbackDocs.map(doc => ({
      id: doc._id,
      // Same key as /teacher-feedback/context, so the page can mark a teacher+subject as reviewed
      contextId: `${doc.teacherId}-${doc.subjectId || doc.subjectName}`,
      subjectId: doc.subjectId || null,
      teacherId: doc.teacherId,
      teacherName: doc.teacherName,
      teacherProfilePic: doc.teacherProfilePic,
      subjectName: doc.subjectName,
      className: doc.className,
      sectionName: doc.sectionName,
      ratings: doc.ratings || {},
      overallRating: doc.overallRating || 0,
      comments: doc.comments || '',
      createdAt: doc.createdAt,
      isAnonymous: Boolean(doc.isAnonymous)
    }));

    res.json(formatted);
    logStudentPortalEvent(req, {
      feature: 'teacher_feedback',
      action: 'feedback_list.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: req.user?.id,
      resultCount: formatted.length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'teacher_feedback',
      action: 'feedback_list.fetch',
      statusCode: 500,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    (req.log || logger).error({ err }, 'Teacher feedback list error');
    res.status(500).json({ error: err.message });
  }
});

// Submit teacher feedback
router.post('/teacher-feedback', authStudent, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    logStudentPortalEvent(req, {
      feature: 'teacher_feedback',
      action: 'feedback_submit.create',
      targetType: 'student',
      targetId: req.user?.id,
      teacherId: req.body?.teacherId || undefined,
      subjectName: req.body?.subjectName || undefined,
    });
    const student = await StudentUser.findById(req.user.id)
      .select('name grade section schoolId campusId')
      .lean();

    if (!student) {
      logStudentPortalEvent(req, {
        feature: 'teacher_feedback',
        action: 'feedback_submit.create',
        outcome: 'not_found',
        statusCode: 404,
        targetType: 'student',
        targetId: req.user?.id,
      });
      return res.status(404).json({ error: 'Student not found' });
    }

    const availability = await resolveTeacherFeedbackAvailability(student.schoolId);
    if (!availability.isOpen) {
      return res.status(403).json({
        error: availability.message || 'Teacher feedback is not open right now',
        reason: availability.reason,
        feedbackWindow: {
          enabled: availability.settings.enabled,
          startDate: availability.settings.startDate,
          endDate: availability.settings.endDate,
        },
      });
    }

    const { teacherId, subjectId, subjectName, ratings = {}, comments = '' } = req.body || {};
    if (!teacherId || !subjectName) {
      return res.status(400).json({ error: 'Teacher and subject are required' });
    }
    const normalizedSubjectName = normalizeString(subjectName);
    const isAnonymous = true;

    const normalizedRatings = {};
    Object.entries(ratings || {}).forEach(([key, value]) => {
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed <= 0) return;
      const bounded = Math.max(1, Math.min(5, parsed));
      normalizedRatings[key] = bounded;
    });
    const ratingValues = Object.values(normalizedRatings);
    if (ratingValues.length === 0) {
      return res.status(400).json({ error: 'Please provide at least one rating' });
    }

    const { classDoc, contexts } = await buildTeacherFeedbackContext(student);
    const selectedContext = contexts.find(ctx => {
      if (ctx.teacherId !== String(teacherId)) return false;
      if (ctx.subjectId && subjectId) {
        return ctx.subjectId === String(subjectId);
      }
      if (!ctx.subjectId && !subjectId) {
        return normalizeString(ctx.subjectName) === normalizedSubjectName;
      }
      return !ctx.subjectId && !subjectId;
    });

    if (!selectedContext) {
      return res.status(400).json({ error: 'Selected teacher or subject is not associated with your class' });
    }

    const teacher = await TeacherUser.findOne({
      _id: teacherId,
      schoolId: student.schoolId
    })
      .select('name profilePic')
      .lean();

    if (!teacher) {
      return res.status(404).json({ error: 'Teacher not found' });
    }

    const overallRating = ratingValues.reduce((sum, value) => sum + value, 0) / ratingValues.length;

    const feedbackDoc = await TeacherFeedback.create({
      schoolId: student.schoolId,
      campusId: student.campusId || req.campusId || null,
      studentId: req.user.id,
      studentName: '',
      isAnonymous,
      classId: selectedContext.classId || classDoc?._id || null,
      className: selectedContext.className || student.grade || '',
      sectionId: selectedContext.sectionId || null,
      sectionName: selectedContext.sectionName || student.section || '',
      teacherId,
      teacherName: teacher.name || selectedContext.teacherName,
      teacherProfilePic: teacher.profilePic || selectedContext.teacherProfilePic || '',
      subjectId: subjectId || selectedContext.subjectId || null,
      subjectName: subjectName || selectedContext.subjectName,
      ratings: normalizedRatings,
      overallRating,
      comments: comments || ''
    });

    res.status(201).json({
      message: 'Feedback submitted',
      feedback: {
        id: feedbackDoc._id,
        teacherId: feedbackDoc.teacherId,
        teacherName: feedbackDoc.teacherName,
        teacherProfilePic: feedbackDoc.teacherProfilePic,
        subjectName: feedbackDoc.subjectName,
        className: feedbackDoc.className,
        sectionName: feedbackDoc.sectionName,
        ratings: feedbackDoc.ratings,
        overallRating: feedbackDoc.overallRating,
        comments: feedbackDoc.comments,
        createdAt: feedbackDoc.createdAt,
        isAnonymous: Boolean(feedbackDoc.isAnonymous)
      }
    });
    logStudentPortalEvent(req, {
      feature: 'teacher_feedback',
      action: 'feedback_submit.create',
      outcome: 'success',
      statusCode: 201,
      targetType: 'teacher_feedback',
      targetId: feedbackDoc._id,
      teacherId: feedbackDoc.teacherId,
      subjectName: feedbackDoc.subjectName,
      overallRating,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'teacher_feedback',
      action: 'feedback_submit.create',
      statusCode: 500,
      err,
      targetType: 'student',
      targetId: req.user?.id,
      teacherId: req.body?.teacherId || undefined,
      subjectName: req.body?.subjectName || undefined,
    });
    (req.log || logger).error({ err }, 'Teacher feedback submit error');
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/student/auth/onboarding — save learning preferences and mark onboarding complete
router.patch('/onboarding', authStudent, async (req, res) => {
  try {
    const { subjects = [], learningStyle = '' } = req.body || {};
    await StudentUser.findByIdAndUpdate(req.user.id, {
      onboardingCompleted: true,
      'learningPreferences.subjects': Array.isArray(subjects) ? subjects.slice(0, 8) : [],
      'learningPreferences.learningStyle': learningStyle || '',
    });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/student/auth/system-badges — return auto-awarded system badges for the student
router.get('/system-badges', authStudent, async (req, res) => {
  try {
    const MasteryScore = require('../models/MasteryScore');
    const studentId = req.user.id;
    const schoolId = req.schoolId;

    const [masteryDocs, student] = await Promise.all([
      MasteryScore.find({ studentId }).lean(),
      StudentUser.findById(studentId).select('attendance attendanceSummary achievements').lean(),
    ]);

    const masteredCount = masteryDocs.filter((m) => m.score >= 75).length;
    const attendancePct = student
      ? ((await summarizeStudentAttendance([{ ...student, _id: studentId }], { schoolId, campusId: req.campusId || null }))
        .get(String(studentId))?.percentage ?? 0)
      : 0;
    const teacherAwardsCount = Array.isArray(student?.achievements) ? student.achievements.length : 0;

    const SYSTEM_BADGE_DEFS = [
      { id: 'first_mastery', label: 'First Topic Mastered', icon: '🏅', description: 'Mastered your first topic (75%+)', condition: masteredCount >= 1 },
      { id: 'five_mastery', label: 'Five Topics Star', icon: '⭐', description: 'Mastered 5 topics', condition: masteredCount >= 5 },
      { id: 'ten_mastery', label: 'Subject Champion', icon: '🏆', description: 'Mastered 10 topics', condition: masteredCount >= 10 },
      { id: 'attendance_80', label: 'Attendance Hero', icon: '📅', description: '80%+ attendance', condition: attendancePct >= 80 },
      { id: 'attendance_95', label: 'Perfect Attendance', icon: '💎', description: '95%+ attendance', condition: attendancePct >= 95 },
      { id: 'first_achievement', label: 'First Achievement', icon: '🌟', description: 'Received first teacher award', condition: teacherAwardsCount >= 1 },
      { id: 'five_achievements', label: 'Award Winner', icon: '🎖️', description: '5 teacher awards', condition: teacherAwardsCount >= 5 },
    ];

    const earned = SYSTEM_BADGE_DEFS.filter((b) => b.condition);
    return res.json({ success: true, data: earned, masteredTopics: masteredCount, attendancePct });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

/* ───────────────────────── Student enrollment drafts (admin) ───────────────────────── */

const resolveDraftScope = (req) => ({
  schoolId: req.admin?.schoolId || req.schoolId || req.body?.schoolId || null,
  campusId: req.campusId || req.admin?.campusId || req.body?.campusId || null,
});

const draftScopeFilter = ({ schoolId, campusId }) => {
  const filter = { schoolId };
  if (campusId) filter.campusId = campusId;
  return filter;
};

const MAX_DRAFTS_PER_SCOPE = 30;

// List drafts for the current admin's school / campus
router.get('/enrollment-drafts', adminAuth, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    const scope = resolveDraftScope(req);
    if (!scope.schoolId) return res.status(400).json({ error: 'schoolId is required' });
    const drafts = await StudentEnrollmentDraft.find(draftScopeFilter(scope))
      .sort({ updatedAt: -1 })
      .limit(MAX_DRAFTS_PER_SCOPE)
      .lean();
    return res.json({ success: true, data: drafts });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Create a new draft, or update an existing one when `id` is supplied
router.post('/enrollment-drafts', adminAuth, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    const scope = resolveDraftScope(req);
    if (!scope.schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const { id, label, className, step, data } = req.body || {};
    const doc = {
      label: String(label || '').trim().slice(0, 120) || 'Untitled draft',
      className: String(className || '').trim().slice(0, 60),
      step: Number.isFinite(Number(step)) ? Math.max(0, Math.floor(Number(step))) : 0,
      data: data && typeof data === 'object' ? data : {},
    };

    if (id && mongoose.isValidObjectId(id)) {
      const updated = await StudentEnrollmentDraft.findOneAndUpdate(
        { _id: id, ...draftScopeFilter(scope) },
        { $set: doc },
        { new: true }
      ).lean();
      if (!updated) return res.status(404).json({ error: 'Draft not found' });
      return res.json({ success: true, data: updated });
    }

    const count = await StudentEnrollmentDraft.countDocuments(draftScopeFilter(scope));
    if (count >= MAX_DRAFTS_PER_SCOPE) {
      return res.status(400).json({ error: `Draft limit reached (${MAX_DRAFTS_PER_SCOPE}). Delete an old draft first.` });
    }

    const created = await StudentEnrollmentDraft.create({
      ...scope,
      ...doc,
      createdBy: req.admin?.username || req.admin?.id || '',
    });
    return res.status(201).json({ success: true, data: created.toObject() });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Delete a draft
router.delete('/enrollment-drafts/:id', adminAuth, async (req, res) => {
  // #swagger.tags = ['Students']
  try {
    const scope = resolveDraftScope(req);
    if (!scope.schoolId) return res.status(400).json({ error: 'schoolId is required' });
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) return res.status(400).json({ error: 'Invalid draft id' });
    const removed = await StudentEnrollmentDraft.findOneAndDelete({ _id: id, ...draftScopeFilter(scope) }).lean();
    if (!removed) return res.status(404).json({ error: 'Draft not found' });
    return res.json({ success: true });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

module.exports = router;
// Shared with the parent feedback routes (same window + teacher rules).
module.exports.feedbackHelpers = { buildTeacherFeedbackContext, resolveTeacherFeedbackAvailability };
