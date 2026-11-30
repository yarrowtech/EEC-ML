/**
 * Copyright (c) 2026 HouseofMusa and YarrowTech
 * All rights reserved. Unauthorized copying, modification, distribution,
 * or duplication is prohibited without prior written permission.
 */

const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const axios = require('axios');
const adminAuth = require('../middleware/adminAuth');
const authTeacher = require('../middleware/authTeacher');
const authStudent = require('../middleware/authStudent');
const LessonPlan = require('../models/LessonPlan');
const LessonPlanCompletion = require('../models/LessonPlanCompletion');
const AcademicYear = require('../models/AcademicYear');
const ClassModel = require('../models/Class');
const Section = require('../models/Section');
const Subject = require('../models/Subject');
const Timetable = require('../models/Timetable');
const TeacherAllocation = require('../models/TeacherAllocation');
const StudentUser = require('../models/StudentUser');
const StudentProgress = require('../models/StudentProgress');
const SmartLearningProgress = require('../models/SmartLearningProgress');
const TeachingMaterial = require('../models/TeachingMaterial');
const PracticePaper = require('../models/PracticePaper');
const Assignment = require('../models/Assignment');
const Notification = require('../models/Notification');
const { logStudentPortalEvent, logStudentPortalError } = require('../utils/studentPortalLogger');
const TryoutResult = require('../models/TryoutResult');
const LabResult = require('../models/LabResult');
const { studentSyllabusCache, smartLearningMapCache, invalidateSmartLearningMapOnContentWrite } = require('../utils/responseCache');
const { getAttachmentDownloadUrl, signAttachmentUrls, parseS3Uri } = require('../utils/s3Storage');
const { buildCloudinaryAttachmentUrl } = require('../utils/cloudinaryUpload');
const { queueVectorDeletion } = require('../services/vectorDeletionService');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8000';
const SUPPORTED_VECTOR_EXTENSIONS = new Set(['pdf', 'docx', 'pptx']);

const normalizeString = (value) => String(value || '').trim();
const DOMPurify = require('isomorphic-dompurify');
// Teacher rich text → safe HTML (formatting + images only; no scripts/handlers).
const RICH_TEXT_TAGS = ['p', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'sub', 'sup', 'mark', 'span', 'div',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'hr',
  'a', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td'];
const sanitizeRichText = (value) => {
  const html = String(value || '').trim();
  if (!html) return '';
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: RICH_TEXT_TAGS,
    ALLOWED_ATTR: ['href', 'target', 'rel', 'src', 'alt', 'title', 'width', 'height', 'style', 'colspan', 'rowspan'],
    ALLOWED_URI_REGEXP: /^(?:https?:|data:image\/(?:png|jpe?g|gif|webp);base64,|\/)/i,
  }).slice(0, 500000);
};
const normalizeLower = (value) => String(value || '').trim().toLowerCase();
const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// StudentUser.grade is usually a bare number ("5") while Class.name / the
// className copied onto LessonPlan/TeachingMaterial/PracticePaper docs is
// often "Class 5" — an anchored `^5$` regex against student.grade then
// matches nothing. Tolerate an optional "Class " prefix on the stored side
// the same way this was already fixed for practicePaperRoutes.js.
const classNameRegex = (value) => ({
  $regex: `^(?:class\\s+)?${escapeRegex(normalizeLower(value).replace(/^class\s+/, ''))}$`,
  $options: 'i',
});
const normalizeStringList = (value) =>
  Array.isArray(value) ? value.map((item) => normalizeString(item)).filter(Boolean) : [];

const normalizeProgressKey = (value) => normalizeLower(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const normalizeTryoutList = (value) =>
  Array.isArray(value) ? value.filter((item) => item && typeof item === 'object' && !Array.isArray(item)) : [];

const SMART_TEACHING_SOURCE_FIELDS = [
  { key: 'learningPaths', label: 'Learning Path', learningType: 'note', materialType: 'note', category: 'theory' },
  { key: 'studyMaterials', label: 'Notes', learningType: 'note', materialType: 'note', category: 'theory' },
  { key: 'mindMaps', label: 'Mind Map', learningType: 'mind_map', materialType: 'interactive', category: 'revision' },
  { key: 'referenceMaterials', label: 'Reference Material', learningType: 'pdf', materialType: 'reading', category: 'reference' },
  { key: 'tryoutSections', label: 'Practice', learningType: 'practice', materialType: 'worksheet', category: 'practice' },
  { key: 'selfAssessments', label: 'Assessment', learningType: 'assessment', materialType: 'interactive', category: 'assessment' },
  { key: 'worksheets', label: 'Worksheet', learningType: 'worksheet', materialType: 'worksheet', category: 'practice' },
];

const normalizeIdValue = (value) => normalizeString(value);

const toPlainText = (items) => normalizeStringList(items).join('\n').trim();

const escapeHtml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const inferAttachmentType = (value) => {
  const parsed = parseResourceRef(value);
  const text = parsed.url || parsed.title;
  if (!text) return 'text';
  if (/youtube\.com|youtu\.be/i.test(text)) return 'video';
  if (/\.pdf(\?|#|$)/i.test(text)) return 'pdf';
  if (/\.pptx?(\?|#|$)/i.test(text)) return 'ppt';
  if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(text)) return 'video';
  if (/^https?:\/\//i.test(text)) return 'link';
  return 'text';
};

// Uploaded-file resources are stored as "s3://bucket/key" (see uploadTeachingFile
// in the teacher lesson-plan builder) alongside plain https:// links — both are
// valid resource references and must survive round-tripping through this parser.
const isResolvableResourceUrl = (value) => /^(https?|s3):\/\//i.test(value);

const parseResourceRef = (value) => {
  const text = normalizeString(value);
  if (!text) return { title: '', url: '' };
  const parts = text.split('::');
  if (parts.length >= 3) {
    const bucket = normalizeString(parts[0]);
    const title = normalizeString(parts[1]);
    const url = normalizeString(parts.slice(2).join('::'));
    return { bucket, title: title || url, url: isResolvableResourceUrl(url) ? url : '' };
  }
  const separator = text.indexOf('::');
  if (separator >= 0) {
    const title = normalizeString(text.slice(0, separator));
    const url = normalizeString(text.slice(separator + 2));
    return { title: title || url, url: isResolvableResourceUrl(url) ? url : '' };
  }
  return {
    title: text,
    url: isResolvableResourceUrl(text) ? text : '',
  };
};

// Uploaded-file references are stored as a raw "s3://bucket/key" marker (private
// bucket, no permanent public URL) or a Cloudinary link (public, permanent).
// Resolve either into a browser-usable inline url plus a forced-download url.
const resolveMaterialLink = async (url, name) => {
  if (!url) return { url: '', downloadUrl: '' };
  if (url.startsWith('s3://')) {
    const [signed] = await signAttachmentUrls([{ url, storageProvider: 's3', name }]);
    return { url: signed.url, downloadUrl: signed.downloadUrl };
  }
  return { url, downloadUrl: buildCloudinaryAttachmentUrl(url, name) };
};

// Walk the smart-learning-map response and resolve every stored resource
// reference (chapter uploads, worksheet uploads, and real TeachingMaterial
// attachments) into working, freshly-signed urls right before it's sent.
const resolveSmartLearningLinks = async (subjects) => {
  const tasks = [];
  const resolveSingle = (item) => {
    if (!item?.url) return;
    tasks.push(resolveMaterialLink(item.url, item.title).then((resolved) => {
      item.url = resolved.url;
      item.downloadUrl = resolved.downloadUrl;
    }));
  };
  const resolveAttachments = (material) => {
    if (!Array.isArray(material?.attachments) || material.attachments.length === 0) return;
    tasks.push(signAttachmentUrls(material.attachments).then((attachments) => {
      material.attachments = attachments;
    }));
  };

  (subjects || []).forEach((subject) => {
    (subject.chapters || []).forEach((chapter) => {
      (chapter.uploads || []).forEach(resolveSingle);
      (chapter.currentAttachments || []).forEach(resolveSingle);
      (chapter.topics || []).forEach((topic) => {
        (topic.subtopics || []).forEach((subtopic) => {
          (subtopic.worksheetUploads || []).forEach(resolveSingle);
          (subtopic.materials || []).forEach(resolveAttachments);
        });
      });
    });
  });

  await Promise.all(tasks);
};

const formatPlanDay = (dateValue) => {
  if (!dateValue) return '';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', { weekday: 'long' });
};

const buildAttachmentList = (items) =>
  normalizeStringList(items)
    .map(parseResourceRef)
    .filter((item) => item.url)
    .map((item, index) => {
      // Uploaded-file refs carry a permanent "s3://bucket/key" marker (see
      // serializeResourceRef on the frontend). Preserve the bucket/key here so
      // signAttachmentUrls/getAttachmentDownloadUrl can re-sign a fresh working
      // url on every future read — without this, the stored url would be a
      // dead string students can never open, since S3 objects aren't public.
      const s3 = item.url.startsWith('s3://') ? parseS3Uri(item.url) : null;
      return {
        name: item.title || `Resource ${index + 1}`,
        url: item.url,
        size: 0,
        type: inferAttachmentType(item.url),
        ...(s3 ? { storageProvider: 's3', s3Bucket: s3.bucket, s3Key: s3.key } : {}),
      };
    });

const getAttachmentExtension = (attachment) => {
  const type = normalizeString(attachment?.type).toLowerCase();
  const name = normalizeString(attachment?.name).toLowerCase();
  const fromName = name.includes('.') ? name.split('.').pop() : '';
  if (fromName) return fromName;
  if (type.includes('pdf')) return 'pdf';
  if (type.includes('docx') || type.includes('word')) return 'docx';
  if (type.includes('pptx') || type.includes('powerpoint') || type.includes('presentation')) return 'pptx';
  return type;
};

const isVectorIngestible = (attachment) =>
  Boolean(attachment?.url) && SUPPORTED_VECTOR_EXTENSIONS.has(getAttachmentExtension(attachment));

const buildVectorSourceId = (material, attachment, index) => {
  const stableAttachmentId = attachment.cloudinaryPublicId || attachment.url || attachment.name || index;
  return `${String(material._id)}:${String(stableAttachmentId)}`;
};

const deleteMaterialVectors = async (materialId, schoolId = null) => {
  try {
    return await axios.delete(`${AI_SERVICE_URL}/ingest/material/${encodeURIComponent(String(materialId))}`, { timeout: 60_000 });
  } catch (err) {
    await queueVectorDeletion(materialId, schoolId, err).catch((queueErr) => console.error('[Smart Learning ingest] failed to queue vector deletion', queueErr.message));
    throw err;
  }
};

const ingestPublishedMaterialAttachments = async (material) => {
  const attachments = Array.isArray(material.attachments) ? material.attachments.filter(isVectorIngestible) : [];
  let academicYearId = material.academicYearId || '';
  if (!academicYearId && material.classId) {
    const classDoc = await ClassModel.findById(material.classId).select('academicYearId').lean();
    academicYearId = classDoc?.academicYearId || '';
  }

  if (!attachments.length) {
    try {
      await deleteMaterialVectors(material._id);
    } catch (err) {
      console.error(
        '[Smart Learning ingest] failed to clear vectors for material',
        String(material._id),
        err.response?.data || err.message
      );
    }
    return { indexedAttachmentCount: 0, failedAttachmentCount: 0 };
  }

  let indexedAttachmentCount = 0;
  let failedAttachmentCount = 0;
  for (let index = 0; index < attachments.length; index += 1) {
    const attachment = attachments[index];
    try {
      const attachmentUrl = await getAttachmentDownloadUrl(attachment);
      const response = await axios.post(
        `${AI_SERVICE_URL}/ingest/material`,
        {
          url: attachmentUrl,
          material_id: String(material._id),
          source_id: buildVectorSourceId(material, attachment, index),
          file_name: attachment.name || '',
          content_type: attachment.type || '',
          replace_existing: index === 0,
          school_id: String(material.schoolId),
          class_id: String(material.classId || ''),
          section_id: String(material.sectionId || ''),
          academic_year_id: String(academicYearId || ''),
          subject_id: String(material.subjectId || ''),
          subject_name: material.subjectName || '',
          curriculum_code: material.curriculumCode || '',
          chapter_id: material.chapterId || '',
          chapter_title: material.chapterTitle || '',
          topic_title: material.topicTitle || '',
        },
        { timeout: 300_000 }
      );
      if ((response.data?.chunks_indexed || 0) > 0) indexedAttachmentCount += 1;
      else failedAttachmentCount += 1;
    } catch (err) {
      failedAttachmentCount += 1;
      console.error(
        '[Smart Learning ingest] failed for material',
        String(material._id),
        attachment.name || attachment.url,
        err.response?.data || err.message
      );
    }
  }

  return { indexedAttachmentCount, failedAttachmentCount };
};

const buildMaterialContent = (label, title, items) => {
  const normalized = normalizeStringList(items);
  if (!normalized.length) return '';
  const body = normalized.map((item) => {
    const resource = parseResourceRef(item);
    const text = resource.url ? `${resource.title} - ${resource.url}` : resource.title;
    return `<li>${escapeHtml(text)}</li>`;
  }).join('');
  return [
    `<h2>${escapeHtml(title)}</h2>`,
    `<h3>${escapeHtml(label)}</h3>`,
    `<ul>${body}</ul>`,
  ].join('');
};

const buildSourceMaterialPayloads = ({ plan, chapter, topic, subTopic, chapterIndex, topicIndex, subTopicIndex }) => {
  const chapterId = normalizeIdValue(chapter?.id) || `chapter-${chapterIndex + 1}`;
  const topicId = normalizeIdValue(topic?.id) || `topic-${chapterIndex + 1}-${topicIndex + 1}`;
  const subTopicId = normalizeIdValue(subTopic?.id) || `subtopic-${chapterIndex + 1}-${topicIndex + 1}-${subTopicIndex + 1}`;
  const chapterTitle = normalizeString(chapter?.title) || `Chapter ${chapterIndex + 1}`;
  const topicTitle = normalizeString(topic?.title) || `Topic ${topicIndex + 1}`;
  const subTopicTitle = normalizeString(subTopic?.title) || `Sub Topic ${subTopicIndex + 1}`;
  const baseTitle = [plan.subject || 'Subject', chapterTitle, topicTitle, subTopicTitle].join(' • ');

  const payloads = [];

  SMART_TEACHING_SOURCE_FIELDS.forEach((field) => {
    const items = normalizeStringList(subTopic?.[field.key]);
    if (!items.length) return;
    payloads.push({
      title: `${baseTitle} • ${field.label}`,
      content: buildMaterialContent(field.label, baseTitle, items),
      attachments: buildAttachmentList(items),
      materialType: field.materialType,
      learningType: field.learningType,
      typeLabel: field.label,
      category: field.category,
      chapterId,
      chapterTitle,
      topicTitle,
      subTopicTitle,
      sourceSubTopicId: subTopicId,
    });
  });

  return {
    baseTitle,
    chapterId,
    chapterTitle,
    topicTitle,
    subTopicTitle,
    payloads,
  };
};

// Publishing / re-publishing / editing a chapter runs this every time — students
// must get ONE "new content" notice per sub-topic, not one per save. The
// dedupeKey (unique) identifies the sub-topic; older notices from before the key
// existed are matched by their text and class so they don't get a twin either.
const createPublishedStudentNotification = async ({ schoolId, campusId, plan, chapterTitle, topicTitle, subTopicTitle }) => {
  const messageParts = [plan.subject || 'Subject', chapterTitle, topicTitle, subTopicTitle].filter(Boolean);
  const title = 'New Smart Teaching content published';
  const message = `${messageParts.join(' • ')} is now available in Smart Learning.`;
  const dedupeKey = ['smart-teaching', String(schoolId), String(plan._id), ...[chapterTitle, topicTitle, subTopicTitle].map((v) => normalizeLower(v))].join(':');
  const existing = await Notification.findOne({
    schoolId,
    $or: [
      { dedupeKey },
      { dedupeKey: { $exists: false }, title, message, classId: plan.classId, sectionId: plan.sectionId },
    ],
  }).select('_id').lean();
  if (existing) return;
  try {
    await Notification.create({
      dedupeKey,
      schoolId,
      campusId: campusId || null,
      title,
      message,
      audience: 'Student',
      classId: plan.classId,
      sectionId: plan.sectionId,
      subjectId: plan.subjectId,
      createdByType: 'teacher',
      createdByTeacherId: plan.teacherId,
      createdByName: plan.teacherName || '',
      className: plan.className || '',
      sectionName: plan.sectionName || '',
      subjectName: plan.subject || '',
      type: 'class_note',
      typeLabel: 'Smart Learning content',
      priority: 'medium',
      category: 'academic',
    });
  } catch (err) {
    if (err?.code !== 11000) throw err; // a parallel publish already created it
  }
};

const publishSmartLearningArtifacts = async ({ schoolId, campusId, plan, chapter, topic, subTopic, chapterIndex, topicIndex, subTopicIndex, publishAssignment = true, publishPracticePaper = true }) => {
  const base = buildSourceMaterialPayloads({ plan, chapter, topic, subTopic, chapterIndex, topicIndex, subTopicIndex });
  const createdMaterials = [];
  let vectorIndexedAttachmentCount = 0;
  let vectorFailedAttachmentCount = 0;

  for (const payload of base.payloads) {
    const materialFilter = {
      schoolId,
      sourceLessonPlanId: plan._id,
      sourceSubTopicId: payload.sourceSubTopicId,
      learningType: payload.learningType,
      chapterId: base.chapterId,
      topicTitle: base.topicTitle,
      subTopicTitle: base.subTopicTitle,
    };
    if (campusId) materialFilter.campusId = campusId;

    let material = await TeachingMaterial.findOne(materialFilter);
    if (material) {
      if (material.content !== payload.content || material.title !== payload.title) {
        material.versions = material.versions || [];
        material.versions.push({
          versionNumber: Number(material.currentVersion || 1),
          content: material.content || '',
          title: material.title || '',
          attachments: Array.isArray(material.attachments) ? material.attachments : [],
          editedBy: plan.teacherId,
          editedAt: new Date(),
          changeDescription: 'Auto-published update',
        });
        material.currentVersion = Number(material.currentVersion || 1) + 1;
      }
      material.title = payload.title;
      material.content = payload.content;
      material.materialType = payload.materialType;
      material.learningType = payload.learningType;
      material.typeLabel = payload.typeLabel;
      material.classId = plan.classId;
      material.sectionId = plan.sectionId;
      material.subjectId = plan.subjectId;
      material.className = plan.className || '';
      material.sectionName = plan.sectionName || '';
      material.subjectName = plan.subject || '';
      material.curriculumCode = plan.curriculumCode || '';
      material.chapterId = base.chapterId;
      material.chapterTitle = base.chapterTitle;
      material.topicTitle = base.topicTitle;
      material.subTopicTitle = base.subTopicTitle;
      material.sourceLessonPlanId = plan._id;
      material.sourceSubTopicId = payload.sourceSubTopicId;
      material.teacherId = plan.teacherId;
      material.teacherName = plan.teacherName || 'Teacher';
      material.status = 'published';
      material.publishedForStudentPortal = true;
      material.publishedAt = new Date();
      material.priority = 'medium';
      material.difficulty = 'intermediate';
      material.category = payload.category;
      material.tags = ['lesson-plan', 'smart-learning', 'auto-published'];
      material.attachments = payload.attachments;
      await material.save();
    } else {
      material = await TeachingMaterial.create({
        schoolId,
        campusId: campusId || null,
        title: payload.title,
        content: payload.content,
        materialType: payload.materialType,
        learningType: payload.learningType,
        typeLabel: payload.typeLabel,
        classId: plan.classId,
        sectionId: plan.sectionId,
        subjectId: plan.subjectId,
        className: plan.className || '',
        sectionName: plan.sectionName || '',
        subjectName: plan.subject || '',
        curriculumCode: plan.curriculumCode || '',
        chapterId: base.chapterId,
        chapterTitle: base.chapterTitle,
        topicTitle: base.topicTitle,
        subTopicTitle: base.subTopicTitle,
        sourceLessonPlanId: plan._id,
        sourceSubTopicId: payload.sourceSubTopicId,
        teacherId: plan.teacherId,
        teacherName: plan.teacherName || 'Teacher',
        status: 'published',
        publishedForStudentPortal: true,
        publishedAt: new Date(),
        priority: 'medium',
        difficulty: 'intermediate',
        category: payload.category,
        tags: ['lesson-plan', 'smart-learning', 'auto-published'],
        attachments: payload.attachments,
      });
    }
    createdMaterials.push(material);
    const vectorResult = await ingestPublishedMaterialAttachments(material);
    vectorIndexedAttachmentCount += vectorResult.indexedAttachmentCount;
    vectorFailedAttachmentCount += vectorResult.failedAttachmentCount;
  }

  let assignment = null;
  const worksheetItems = normalizeStringList(subTopic?.worksheets);
  if (publishAssignment && worksheetItems.length > 0) {
    const assignmentFilter = {
      schoolId,
      sourceLessonPlanId: plan._id,
      chapterId: base.chapterId,
      topicTitle: base.topicTitle,
      subTopicTitle: base.subTopicTitle,
      type: 'Worksheet',
    };
    if (campusId) assignmentFilter.campusId = campusId;
    assignment = await Assignment.findOne(assignmentFilter);
    if (assignment) {
      assignment.teacherId = plan.teacherId;
      assignment.title = `${base.baseTitle} • Worksheet Assignment`;
      assignment.description = toPlainText(worksheetItems) || `Auto-published worksheet from ${base.subTopicTitle}`;
      assignment.subject = plan.subject || '';
      assignment.topic = base.topicTitle;
      assignment.difficulty = 'Medium';
      assignment.class = plan.className || '';
      assignment.section = plan.sectionName || '';
      assignment.classId = plan.classId;
      assignment.sectionId = plan.sectionId;
      assignment.chapterId = base.chapterId;
      assignment.chapterTitle = base.chapterTitle;
      assignment.topicTitle = base.topicTitle;
      assignment.subTopicTitle = base.subTopicTitle;
      assignment.sourceLessonPlanId = plan._id;
      assignment.marks = Math.max(10, worksheetItems.length * 10);
      assignment.attachments = buildAttachmentList(worksheetItems);
      assignment.submissionFormat = 'text';
      assignment.status = 'active';
      assignment.publishedForStudentPortal = true;
      assignment.dueDate = plan.date || new Date();
      await assignment.save();
    } else {
      assignment = await Assignment.create({
        schoolId,
        campusId: campusId || null,
        teacherId: plan.teacherId,
        title: `${base.baseTitle} • Worksheet Assignment`,
        description: toPlainText(worksheetItems) || `Auto-published worksheet from ${base.subTopicTitle}`,
        subject: plan.subject || '',
        topic: base.topicTitle,
        type: 'Worksheet',
        difficulty: 'Medium',
        class: plan.className || '',
        section: plan.sectionName || '',
        classId: plan.classId,
        sectionId: plan.sectionId,
        chapterId: base.chapterId,
        chapterTitle: base.chapterTitle,
        topicTitle: base.topicTitle,
        subTopicTitle: base.subTopicTitle,
        sourceLessonPlanId: plan._id,
        marks: Math.max(10, worksheetItems.length * 10),
        attachments: buildAttachmentList(worksheetItems),
        submissionFormat: 'text',
        status: 'active',
        publishedForStudentPortal: true,
        dueDate: plan.date || new Date(),
      });
    }
  }

  let paper = null;
  if (publishPracticePaper) {
    const outline = subTopic?.questionPapers || {};
    const mkQuestion = (label, difficulty, marks) => ({
      questionText: String(outline?.[label] || '').trim() || `${base.subTopicTitle} (${label})`,
      questionType: 'short_answer',
      options: [],
      correctAnswer: '',
      explanation: '',
      marks,
      difficulty,
    });

    const hasAnyOutline = Boolean(
      normalizeString(outline?.basic) || normalizeString(outline?.intermediate) || normalizeString(outline?.advanced)
    );

    if (hasAnyOutline) {
      const questions = [
        mkQuestion('basic', 'easy', 2),
        mkQuestion('intermediate', 'medium', 3),
        mkQuestion('advanced', 'hard', 5),
      ];

      const paperFilter = {
        schoolId,
        sourceLessonPlanId: plan._id,
        chapterId: base.chapterId,
        topicTitle: base.topicTitle,
        subTopicTitle: base.subTopicTitle,
        paperType: 'practice_set',
      };
      if (campusId) paperFilter.campusId = campusId;
      paper = await PracticePaper.findOne(paperFilter);
      if (paper) {
        paper.teachingMaterialId = createdMaterials[0]?._id || null;
        paper.title = `${base.baseTitle} • Practice Paper`;
        paper.description = `Auto-generated from lesson planner subtopic: ${base.subTopicTitle}`;
        paper.classId = plan.classId;
        paper.sectionId = plan.sectionId;
        paper.subjectId = plan.subjectId;
        paper.className = plan.className || '';
        paper.sectionName = plan.sectionName || '';
        paper.subjectName = plan.subject || '';
        paper.chapterId = base.chapterId;
        paper.chapterTitle = base.chapterTitle;
        paper.topicTitle = base.topicTitle;
        paper.subTopicTitle = base.subTopicTitle;
        paper.sourceLessonPlanId = plan._id;
        paper.teacherId = plan.teacherId;
        paper.teacherName = plan.teacherName || 'Teacher';
        paper.questions = questions;
        paper.duration = 20;
        paper.difficulty = 'mixed';
        paper.chapter = base.chapterTitle;
        paper.topics = [base.topicTitle, base.subTopicTitle].filter(Boolean);
        paper.passingPercentage = 40;
        paper.status = 'published';
        paper.publishedForStudentPortal = true;
        paper.publishedAt = new Date();
        paper.tags = ['lesson-plan', 'smart-learning', 'auto-published'];
        await paper.save();
      } else {
        paper = await PracticePaper.create({
          schoolId,
          campusId: campusId || null,
          teachingMaterialId: createdMaterials[0]?._id || null,
          title: `${base.baseTitle} • Practice Paper`,
          description: `Auto-generated from lesson planner subtopic: ${base.subTopicTitle}`,
          paperType: 'practice_set',
          classId: plan.classId,
          sectionId: plan.sectionId,
          subjectId: plan.subjectId,
          className: plan.className || '',
          sectionName: plan.sectionName || '',
          subjectName: plan.subject || '',
          chapterId: base.chapterId,
          chapterTitle: base.chapterTitle,
          topicTitle: base.topicTitle,
          subTopicTitle: base.subTopicTitle,
          sourceLessonPlanId: plan._id,
          teacherId: plan.teacherId,
          teacherName: plan.teacherName || 'Teacher',
          questions,
          duration: 20,
          difficulty: 'mixed',
          chapter: base.chapterTitle,
          topics: [base.topicTitle, base.subTopicTitle].filter(Boolean),
          passingPercentage: 40,
          status: 'published',
          publishedForStudentPortal: true,
          publishedAt: new Date(),
          tags: ['lesson-plan', 'smart-learning', 'auto-published'],
        });
      }
    }
  }

  await createPublishedStudentNotification({
    schoolId,
    campusId,
    plan,
    chapterTitle: base.chapterTitle,
    topicTitle: base.topicTitle,
    subTopicTitle: base.subTopicTitle,
  });

  return {
    materials: createdMaterials,
    assignment,
    paper,
    vectorIndexedAttachmentCount,
    vectorFailedAttachmentCount,
  };
};

const publishPlanLevelResourceMaterial = async ({ schoolId, campusId, plan }) => {
  const items = normalizeStringList(plan.materialsNeeded);
  const attachments = buildAttachmentList(items);
  if (!attachments.length) {
    return {
      material: null,
      vectorIndexedAttachmentCount: 0,
      vectorFailedAttachmentCount: 0,
    };
  }

  const chapterTitle = normalizeString(plan.title) || 'Study Materials';
  const materialFilter = {
    schoolId,
    sourceLessonPlanId: plan._id,
    sourceSubTopicId: 'plan-materials-needed',
    learningType: 'pdf',
  };
  if (campusId) materialFilter.campusId = campusId;

  const payload = {
    title: `${plan.subject || 'Subject'} • ${chapterTitle} • Uploaded Materials`,
    content: buildMaterialContent('Uploaded Materials', chapterTitle, items),
    attachments,
    materialType: 'reading',
    learningType: 'pdf',
    typeLabel: 'Uploaded Materials',
    category: 'reference',
    chapterId: normalizeIdValue(plan._id),
    chapterTitle,
    topicTitle: chapterTitle,
    subTopicTitle: 'Uploaded Materials',
    sourceSubTopicId: 'plan-materials-needed',
  };

  let material = await TeachingMaterial.findOne(materialFilter);
  if (material) {
    material.title = payload.title;
    material.content = payload.content;
    material.materialType = payload.materialType;
    material.learningType = payload.learningType;
    material.typeLabel = payload.typeLabel;
    material.classId = plan.classId;
    material.sectionId = plan.sectionId;
    material.subjectId = plan.subjectId;
    material.className = plan.className || '';
    material.sectionName = plan.sectionName || '';
    material.subjectName = plan.subject || '';
    material.curriculumCode = plan.curriculumCode || '';
    material.chapterId = payload.chapterId;
    material.chapterTitle = payload.chapterTitle;
    material.topicTitle = payload.topicTitle;
    material.subTopicTitle = payload.subTopicTitle;
    material.sourceLessonPlanId = plan._id;
    material.sourceSubTopicId = payload.sourceSubTopicId;
    material.teacherId = plan.teacherId;
    material.teacherName = plan.teacherName || 'Teacher';
    material.status = 'published';
    material.publishedForStudentPortal = true;
    material.publishedAt = new Date();
    material.priority = 'medium';
    material.difficulty = 'intermediate';
    material.category = payload.category;
    material.tags = ['lesson-plan', 'smart-learning', 'uploaded-material'];
    material.attachments = payload.attachments;
    await material.save();
  } else {
    material = await TeachingMaterial.create({
      schoolId,
      campusId: campusId || null,
      title: payload.title,
      content: payload.content,
      materialType: payload.materialType,
      learningType: payload.learningType,
      typeLabel: payload.typeLabel,
      classId: plan.classId,
      sectionId: plan.sectionId,
      subjectId: plan.subjectId,
      className: plan.className || '',
      sectionName: plan.sectionName || '',
      subjectName: plan.subject || '',
      curriculumCode: plan.curriculumCode || '',
      chapterId: payload.chapterId,
      chapterTitle: payload.chapterTitle,
      topicTitle: payload.topicTitle,
      subTopicTitle: payload.subTopicTitle,
      sourceLessonPlanId: plan._id,
      sourceSubTopicId: payload.sourceSubTopicId,
      teacherId: plan.teacherId,
      teacherName: plan.teacherName || 'Teacher',
      status: 'published',
      publishedForStudentPortal: true,
      publishedAt: new Date(),
      priority: 'medium',
      difficulty: 'intermediate',
      category: payload.category,
      tags: ['lesson-plan', 'smart-learning', 'uploaded-material'],
      attachments: payload.attachments,
    });
  }

  const vectorResult = await ingestPublishedMaterialAttachments(material);
  return { material, ...vectorResult };
};

const publishPlanSmartLearningArtifacts = async ({ schoolId, campusId, plan }) => {
  const planner = sanitizePlannerContent(plan.plannerContent);
  const publishedArtifacts = [];
  const planResource = await publishPlanLevelResourceMaterial({ schoolId, campusId, plan });

  for (let chapterIndex = 0; chapterIndex < (planner.chapters || []).length; chapterIndex += 1) {
    const chapter = planner.chapters[chapterIndex];
    for (let topicIndex = 0; topicIndex < (chapter.topics || []).length; topicIndex += 1) {
      const topic = chapter.topics[topicIndex];
      for (let subTopicIndex = 0; subTopicIndex < (topic.subTopics || []).length; subTopicIndex += 1) {
        const subTopic = topic.subTopics[subTopicIndex];
        const artifacts = await publishSmartLearningArtifacts({
          schoolId,
          campusId,
          plan,
          chapter,
          topic,
          subTopic,
          chapterIndex,
          topicIndex,
          subTopicIndex,
        });
        publishedArtifacts.push(artifacts);
      }
    }
  }

  return {
    publishedArtifacts,
    publishedCount: publishedArtifacts.length,
    vectorIndexedAttachmentCount: publishedArtifacts.reduce(
      (sum, item) => sum + Number(item?.vectorIndexedAttachmentCount || 0),
      Number(planResource.vectorIndexedAttachmentCount || 0)
    ),
    vectorFailedAttachmentCount: publishedArtifacts.reduce(
      (sum, item) => sum + Number(item?.vectorFailedAttachmentCount || 0),
      Number(planResource.vectorFailedAttachmentCount || 0)
    ),
  };
};

const sanitizePlannerContent = (value) => {
  if (!value || typeof value !== 'object') return { chapters: [] };
  const chapters = Array.isArray(value.chapters) ? value.chapters : [];

  return {
    chapters: chapters.map((chapter, chapterIndex) => {
      const topics = Array.isArray(chapter?.topics) ? chapter.topics : [];
      return {
        id: normalizeString(chapter?.id) || `chapter-${chapterIndex + 1}`,
        title: normalizeString(chapter?.title),
        // Textbook chapter this lesson belongs to (e.g. Chapter 1 — "Computer Basics").
        unitNumber: Number.isFinite(Number(chapter?.unitNumber)) && Number(chapter?.unitNumber) > 0 ? Math.floor(Number(chapter.unitNumber)) : null,
        unitTitle: normalizeString(chapter?.unitTitle).slice(0, 120),
        topics: topics.map((topic, topicIndex) => {
          const subTopics = Array.isArray(topic?.subTopics) ? topic.subTopics : [];
          return {
            id: normalizeString(topic?.id) || `topic-${chapterIndex + 1}-${topicIndex + 1}`,
            title: normalizeString(topic?.title),
            subTopics: subTopics.map((subTopic, subTopicIndex) => ({
              id: normalizeString(subTopic?.id) || `subtopic-${chapterIndex + 1}-${topicIndex + 1}-${subTopicIndex + 1}`,
              title: normalizeString(subTopic?.title),
              learningPaths: normalizeStringList(subTopic?.learningPaths),
              studyMaterials: normalizeStringList(subTopic?.studyMaterials),
              mindMaps: normalizeStringList(subTopic?.mindMaps),
              worksheets: normalizeStringList(subTopic?.worksheets),
              referenceMaterials: normalizeStringList(subTopic?.referenceMaterials),
              tryoutSections: normalizeTryoutList(subTopic?.tryoutSections),
              // Virtual lab experiments ("Practical" mode of the chapter).
              labExperiments: normalizeTryoutList(subTopic?.labExperiments),
              selfAssessments: normalizeStringList(subTopic?.selfAssessments),
              questionPapers: {
                basic: normalizeString(subTopic?.questionPapers?.basic),
                intermediate: normalizeString(subTopic?.questionPapers?.intermediate),
                advanced: normalizeString(subTopic?.questionPapers?.advanced),
              },
            })),
          };
        }),
      };
    }),
  };
};

const resolveSchoolId = (req) => req.schoolId || req.admin?.schoolId || req.user?.schoolId || null;

const resolveCampusId = (req) => req.campusId || req.admin?.campusId || req.user?.campusId || null;

const buildClassFilter = (schoolId, campusId) => {
  const filter = { schoolId };
  if (campusId) filter.campusId = campusId;
  return filter;
};

const buildSectionFilter = (schoolId, campusId, classId) => {
  const filter = { schoolId, classId };
  if (campusId) filter.campusId = campusId;
  return filter;
};

const buildTimetableFilter = (schoolId, campusId, classId, sectionId) => {
  const filter = { schoolId, classId, sectionId };
  if (campusId) filter.campusId = campusId;
  return filter;
};

const parsePlanDate = (value) => {
  const normalized = normalizeString(value);
  const pureDateMatch = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (pureDateMatch) {
    const year = Number(pureDateMatch[1]);
    const month = Number(pureDateMatch[2]);
    const day = Number(pureDateMatch[3]);
    const localDate = new Date(year, month - 1, day);
    if (!Number.isNaN(localDate.getTime())) return localDate;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed;
};

const toDayStart = (value) => {
  const parsed = parsePlanDate(value);
  if (!parsed) return null;
  parsed.setHours(0, 0, 0, 0);
  return parsed;
};

const normalizeCompletionPayload = ({ status, isCompleted, completionPercent }) => {
  const explicitStatus = normalizeLower(status);
  const normalizedPercent = Number.isFinite(Number(completionPercent))
    ? Math.max(0, Math.min(100, Number(completionPercent)))
    : null;
  const normalizedCompleted = typeof isCompleted === 'boolean' ? isCompleted : null;

  if (explicitStatus === 'completed') {
    return { status: 'completed', isCompleted: true, completionPercent: 100 };
  }
  if (explicitStatus === 'in_progress') {
    return {
      status: 'in_progress',
      isCompleted: false,
      completionPercent: normalizedPercent === null ? 50 : normalizedPercent,
    };
  }
  if (explicitStatus === 'pending') {
    return { status: 'pending', isCompleted: false, completionPercent: 0 };
  }

  if (normalizedCompleted === true) {
    return { status: 'completed', isCompleted: true, completionPercent: 100 };
  }
  if (normalizedPercent !== null) {
    if (normalizedPercent >= 100) return { status: 'completed', isCompleted: true, completionPercent: 100 };
    if (normalizedPercent > 0) return { status: 'in_progress', isCompleted: false, completionPercent: normalizedPercent };
  }

  return { status: 'pending', isCompleted: false, completionPercent: 0 };
};

const getAllocationCombos = async ({ schoolId, campusId, classId, sectionId, teacherId = null }) => {
  const allocationFilter = { schoolId, classId, sectionId };
  if (teacherId) allocationFilter.teacherId = teacherId;
  if (campusId) {
    allocationFilter.$or = [
      { campusId },
      { campusId: null },
      { campusId: { $exists: false } },
    ];
  }

  const [timetables, allocations] = await Promise.all([
    Timetable.find(buildTimetableFilter(schoolId, campusId, classId, sectionId))
      .populate('entries.teacherId', 'name')
      .populate('entries.subjectId', 'name')
      .lean(),
    TeacherAllocation.find(allocationFilter)
      .populate('teacherId', 'name')
      .populate('subjectId', 'name')
      .lean(),
  ]);

  const comboMap = new Map();
  const addCombo = ({ teacher, subject }) => {
    const tid = teacher?._id;
    const sid = subject?._id;
    const tname = normalizeString(teacher?.name);
    const sname = normalizeString(subject?.name);
    if (!tid || !sid || !tname || !sname) return;
    if (teacherId && String(tid) !== String(teacherId)) return;

    const key = `${tid}::${sid}`;
    if (!comboMap.has(key)) {
      comboMap.set(key, {
        teacherId: String(tid),
        teacherName: tname,
        subjectId: String(sid),
        subjectName: sname,
        label: `${tname} (${sname})`,
      });
    }
  };

  timetables.forEach((tt) => {
    (tt.entries || []).forEach((entry) => {
      addCombo({ teacher: entry.teacherId, subject: entry.subjectId });
    });
  });
  allocations.forEach((allocation) => {
    addCombo({ teacher: allocation.teacherId, subject: allocation.subjectId });
  });

  return Array.from(comboMap.values()).sort((a, b) => a.label.localeCompare(b.label));
};

const resolvePlanPayload = async ({ schoolId, campusId, payload, forcedTeacherId = null }) => {
  const {
    classId,
    sectionId,
    teacherId: incomingTeacherId,
    subjectId,
    title,
    subject,
    date,
    duration,
    learningObjectives,
    instructionalFlow,
    introduction,
    explanation,
    recap,
    didYouKnow,
    introductionHtml,
    explanationHtml,
    recapHtml,
    didYouKnowHtml,
    materialsNeeded,
    additionalNotes,
    plannerContent,
  } = payload || {};

  const teacherId = forcedTeacherId || incomingTeacherId;

  if (!classId || !sectionId || !teacherId || !subjectId || !title || !date) {
    return { error: 'classId, sectionId, teacherId, subjectId, title and date are required' };
  }

  const classFilter = { schoolId, _id: classId };
  if (campusId) classFilter.campusId = campusId;
  const classDoc = await ClassModel.findOne(classFilter).lean();
  if (!classDoc) return { error: 'Class not found', status: 404 };

  const sectionFilter = { schoolId, classId, _id: sectionId };
  if (campusId) sectionFilter.campusId = campusId;
  const sectionDoc = await Section.findOne(sectionFilter).lean();
  if (!sectionDoc) return { error: 'Section not found', status: 404 };

  const combos = await getAllocationCombos({ schoolId, campusId, classId, sectionId, teacherId: forcedTeacherId || null });
  const selectedCombo = combos.find((item) => String(item.teacherId) === String(teacherId) && String(item.subjectId) === String(subjectId));

  if (!selectedCombo) {
    return {
      error: forcedTeacherId
        ? 'You are not allocated to this class/section with this subject in timetable'
        : 'Selected teacher is not allocated for this class/section with this subject in timetable',
      status: 403,
    };
  }

  const parsedDate = parsePlanDate(date);
  if (!parsedDate) return { error: 'Invalid date' };

  return {
    data: {
      classId,
      sectionId,
      teacherId,
      subjectId,
      className: classDoc.name || '',
      sectionName: sectionDoc.name || '',
      teacherName: selectedCombo.teacherName || 'Teacher',
      subject: normalizeString(subject) || selectedCombo.subjectName,
      title: normalizeString(title),
      date: parsedDate,
      duration: normalizeString(duration),
      learningObjectives: Array.isArray(learningObjectives)
        ? learningObjectives.map((item) => normalizeString(item)).filter(Boolean)
        : [],
      instructionalFlow: Array.isArray(instructionalFlow)
        ? instructionalFlow
            .filter((item) => item && typeof item === 'object')
            .map((item) => ({
              id: normalizeString(item.id),
              phase: normalizeString(item.phase),
              duration: normalizeString(item.duration),
              description: normalizeString(item.description),
            }))
        : [],
      introduction: normalizeString(introduction),
      explanation: normalizeString(explanation),
      recap: normalizeString(recap),
      didYouKnow: normalizeString(didYouKnow),
      introductionHtml: sanitizeRichText(introductionHtml),
      explanationHtml: sanitizeRichText(explanationHtml),
      recapHtml: sanitizeRichText(recapHtml),
      didYouKnowHtml: sanitizeRichText(didYouKnowHtml),
      materialsNeeded: Array.isArray(materialsNeeded)
        ? materialsNeeded.map((item) => normalizeString(item)).filter(Boolean)
        : [],
      additionalNotes: normalizeString(additionalNotes),
      plannerContent: sanitizePlannerContent(plannerContent),
      // AI workflow trigger fields — passed through as-is
      curriculumCode:    normalizeString(payload?.curriculumCode),
      hingeQuestion:     normalizeString(payload?.hingeQuestion),
      hingeOptions:      Array.isArray(payload?.hingeOptions) ? payload.hingeOptions.map(String) : [],
      hingeAnswer:       Number(payload?.hingeAnswer) || 0,
      hingeThreshold:    Number(payload?.hingeThreshold) || 50,
      exitQuizThreshold: Number(payload?.exitQuizThreshold) || 60,
    },
  };
};

// Teacher/admin lesson-plan writes change what students see in the learning map.
router.use(invalidateSmartLearningMapOnContentWrite);
router.use(studentSyllabusCache.invalidateOnWrite);

router.get('/admin/options', adminAuth, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const requestedClassId = normalizeString(req.query?.classId);
    const requestedSectionId = normalizeString(req.query?.sectionId);

    const classes = await ClassModel.find(buildClassFilter(schoolId, campusId))
      .select('name')
      .sort({ name: 1 })
      .lean();

    let sections = [];
    if (requestedClassId) {
      sections = await Section.find(buildSectionFilter(schoolId, campusId, requestedClassId))
        .select('name classId')
        .sort({ name: 1 })
        .lean();
    }

    const allocations = requestedClassId && requestedSectionId
      ? await getAllocationCombos({ schoolId, campusId, classId: requestedClassId, sectionId: requestedSectionId })
      : [];

    res.json({
      classes: classes.map((item) => ({ id: String(item._id), name: item.name })),
      sections: sections.map((item) => ({ id: String(item._id), name: item.name, classId: String(item.classId) })),
      allocations,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/teacher/options', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const requestedClassId = normalizeString(req.query?.classId);
    const requestedSectionId = normalizeString(req.query?.sectionId);
    const activeYear = await AcademicYear.findOne({ schoolId, isActive: true }).select('_id').lean();
    const activeYearId = normalizeString(activeYear?._id);

    const ttFilter = { schoolId, 'entries.teacherId': teacherId };
    if (campusId) ttFilter.campusId = campusId;
    const teacherAllocationFilter = { schoolId, teacherId };
    if (campusId) {
      teacherAllocationFilter.$or = [
        { campusId },
        { campusId: null },
        { campusId: { $exists: false } },
      ];
    }

    const [teacherTables, teacherAllocations] = await Promise.all([
      Timetable.find(ttFilter)
        .populate('classId', 'name academicYearId standard stream')
        .populate('sectionId', 'name')
        .populate('entries.subjectId', 'name')
        .lean(),
      TeacherAllocation.find(teacherAllocationFilter)
        .populate('classId', 'name academicYearId standard stream')
        .populate('sectionId', 'name')
        .lean(),
    ]);

    const activeTeacherTables = activeYearId
      ? teacherTables.filter((tt) => {
          const timetableYearId = normalizeString(tt.academicYearId);
          const classYearId = normalizeString(tt.classId?.academicYearId);
          return (timetableYearId || classYearId) === activeYearId;
        })
      : teacherTables;
    const activeTeacherAllocations = activeYearId
      ? teacherAllocations.filter((allocation) => (
          normalizeString(allocation.classId?.academicYearId) === activeYearId
        ))
      : teacherAllocations;

    const classMap = new Map();
    const sectionMap = new Map();
    const classNameKeys = new Set();

    const addClassSection = (classDoc, sectionDoc) => {
      const cid = String(classDoc?._id || '');
      const sid = String(sectionDoc?._id || '');
      if (!cid || !sid) return;
      const className = normalizeString(classDoc?.name);
      const classStream = normalizeLower(classDoc?.stream);
      const classNameKey = `${normalizeLower(className)}::${classStream}`;
      const classLabel = classStream
        ? `${className} (${classStream.charAt(0).toUpperCase()}${classStream.slice(1)})`
        : className;
      if (className && !classNameKeys.has(classNameKey)) {
        classNameKeys.add(classNameKey);
        classMap.set(cid, { id: cid, name: classLabel });
      }
      const skey = `${cid}::${sid}`;
      if (!sectionMap.has(skey)) sectionMap.set(skey, { id: sid, classId: cid, name: sectionDoc?.name || '' });
    };

    activeTeacherTables.forEach((tt) => {
      addClassSection(tt.classId, tt.sectionId);
    });
    activeTeacherAllocations.forEach((allocation) => {
      addClassSection(allocation.classId, allocation.sectionId);
    });

    const classes = Array.from(classMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    const sections = Array.from(sectionMap.values())
      .filter((sec) => !requestedClassId || sec.classId === requestedClassId)
      .sort((a, b) => a.name.localeCompare(b.name));

    let subjects = [];
    if (requestedClassId && requestedSectionId) {
      const combos = await getAllocationCombos({
        schoolId,
        campusId,
        classId: requestedClassId,
        sectionId: requestedSectionId,
        teacherId,
      });
      subjects = combos.map((combo) => ({
        subjectId: combo.subjectId,
        subjectName: combo.subjectName,
      }));
    }

    res.json({ classes, sections, subjects });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/admin', adminAuth, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const filter = { schoolId };
    if (campusId) filter.campusId = campusId;

    const plans = await LessonPlan.find(filter).sort({ date: -1, createdAt: -1 }).lean();
    res.json(plans);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/admin', adminAuth, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const resolved = await resolvePlanPayload({ schoolId, campusId, payload: req.body });
    if (resolved.error) return res.status(resolved.status || 400).json({ error: resolved.error });

    const plan = await LessonPlan.create({
      schoolId,
      campusId: campusId || null,
      ...resolved.data,
      createdBy: req.admin?.id || null,
      updatedBy: req.admin?.id || null,
    });

    res.status(201).json({ message: 'Lesson plan created', plan });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/admin/:id', adminAuth, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const filter = { _id: id, schoolId };
    if (campusId) filter.campusId = campusId;

    const existing = await LessonPlan.findOne(filter);
    if (!existing) return res.status(404).json({ error: 'Lesson plan not found' });

    const resolved = await resolvePlanPayload({ schoolId, campusId, payload: req.body });
    if (resolved.error) return res.status(resolved.status || 400).json({ error: resolved.error });

    Object.assign(existing, resolved.data, { updatedBy: req.admin?.id || null });
    if (existing.status === 'published') {
      existing.status = 'draft';
      existing.publishedAt = null;
      existing.publishedBy = null;
    }
    await existing.save();

    res.json({ message: 'Lesson plan updated', plan: existing });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/admin/:id', adminAuth, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const filter = { _id: id, schoolId };
    if (campusId) filter.campusId = campusId;

    const deleted = await LessonPlan.findOneAndDelete(filter);
    if (!deleted) return res.status(404).json({ error: 'Lesson plan not found' });

    res.json({ message: 'Lesson plan deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/teacher/my', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const plans = await LessonPlan.find(filter).sort({ date: -1, createdAt: -1 }).lean();
    res.json(plans);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Published chapters by the OTHER teachers of the same class/section (and
// subject) — read-only for the requesting teacher, tagged with the author.
// Editing/deleting stays restricted to the owner by every write route
// (they all filter by teacherId).
router.get('/teacher/class-shared', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const classId = normalizeString(req.query?.classId);
    const sectionId = normalizeString(req.query?.sectionId);
    const subjectId = normalizeString(req.query?.subjectId);
    if (!schoolId || !teacherId) return res.status(400).json({ error: 'schoolId and teacherId are required' });
    if (!mongoose.Types.ObjectId.isValid(classId) || !mongoose.Types.ObjectId.isValid(sectionId)) {
      return res.status(400).json({ error: 'classId and sectionId are required' });
    }

    // Only teachers who teach this class/section may see its shared plans.
    const combos = await getAllocationCombos({ schoolId, campusId, classId, sectionId });
    if (!combos.some((c) => String(c.teacherId) === String(teacherId))) {
      return res.status(403).json({ error: 'You are not assigned to this class' });
    }

    const filter = {
      schoolId,
      classId,
      sectionId,
      teacherId: { $ne: teacherId },
      status: 'published',
      isDraft: false,
    };
    if (mongoose.Types.ObjectId.isValid(subjectId)) filter.subjectId = subjectId;
    if (campusId) filter.campusId = campusId;

    const plans = await LessonPlan.find(filter).sort({ date: -1, createdAt: -1 }).lean();
    const nameById = new Map(combos.map((c) => [String(c.teacherId), c.teacherName]));
    const missing = [...new Set(plans.map((p) => String(p.teacherId)).filter((id) => !nameById.has(id)))];
    if (missing.length) {
      const TeacherUser = require('../models/TeacherUser');
      const teachers = await TeacherUser.find({ _id: { $in: missing } }).select('name').lean();
      teachers.forEach((t) => nameById.set(String(t._id), t.name));
    }
    res.set('Cache-Control', 'no-store');
    return res.json(plans.map((p) => ({ ...p, authorName: p.teacherName || nameById.get(String(p.teacherId)) || 'Another teacher' })));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/teacher/drafts', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { schoolId, teacherId, isDraft: true };
    if (campusId) filter.campusId = campusId;

    const drafts = await LessonPlan.find(filter).sort({ updatedAt: -1 }).lean();
    res.json({ success: true, data: drafts });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/teacher/draft/:id', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: id, schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const draft = await LessonPlan.findOne(filter).lean();
    if (!draft) return res.status(404).json({ error: 'Draft not found' });

    res.json({ success: true, data: draft });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/teacher/draft', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const { title, rawChapters, classId, sectionId, subjectId } = req.body;

    const draftData = {
      schoolId,
      campusId: campusId || null,
      teacherId,
      title: normalizeString(title) || 'Untitled Draft',
      rawChapters: rawChapters || [],
      isDraft: true,
      status: 'draft',
      learningObjectives: [],
      materialsNeeded: [],
      additionalNotes: '',
      plannerContent: { chapters: [] }
    };

    // Only add IDs if they are valid ObjectIds
    if (classId && mongoose.Types.ObjectId.isValid(classId)) {
      draftData.classId = classId;
    }
    if (sectionId && mongoose.Types.ObjectId.isValid(sectionId)) {
      draftData.sectionId = sectionId;
    }
    if (subjectId && mongoose.Types.ObjectId.isValid(subjectId)) {
      draftData.subjectId = subjectId;
    }

    const plan = await LessonPlan.create(draftData);

    res.status(201).json({ success: true, message: 'Draft created', data: plan });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/teacher/draft/:id', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: id, schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const existing = await LessonPlan.findOne(filter);
    if (!existing) return res.status(404).json({ error: 'Draft not found' });

    const { title, rawChapters, classId, sectionId, subjectId } = req.body;

    if (title !== undefined) existing.title = normalizeString(title) || 'Untitled Draft';
    if (rawChapters !== undefined) existing.rawChapters = rawChapters;

    // Only update IDs if they are valid ObjectIds or explicitly null
    if (classId !== undefined) {
      existing.classId = (classId && mongoose.Types.ObjectId.isValid(classId)) ? classId : null;
    }
    if (sectionId !== undefined) {
      existing.sectionId = (sectionId && mongoose.Types.ObjectId.isValid(sectionId)) ? sectionId : null;
    }
    if (subjectId !== undefined) {
      existing.subjectId = (subjectId && mongoose.Types.ObjectId.isValid(subjectId)) ? subjectId : null;
    }

    await existing.save();

    res.json({ success: true, message: 'Draft updated', data: existing });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/teacher/:lessonPlanId/status', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const lessonPlanId = req.params?.lessonPlanId;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const planFilter = { _id: lessonPlanId, schoolId, teacherId };
    if (campusId) planFilter.campusId = campusId;
    const plan = await LessonPlan.findOne(planFilter).lean();
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });

    const statusFilter = { schoolId, lessonPlanId, teacherId };
    if (campusId) statusFilter.campusId = campusId;
    const statuses = await LessonPlanCompletion.find(statusFilter).sort({ date: -1, createdAt: -1 }).lean();

    res.json(statuses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/teacher/:lessonPlanId/status', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const lessonPlanId = req.params?.lessonPlanId;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const planFilter = { _id: lessonPlanId, schoolId, teacherId };
    if (campusId) planFilter.campusId = campusId;
    const plan = await LessonPlan.findOne(planFilter).lean();
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });

    const dayDate = toDayStart(req.body?.date);
    if (!dayDate) return res.status(400).json({ error: 'Valid date is required' });
    const normalized = normalizeCompletionPayload({
      status: req.body?.status,
      isCompleted: req.body?.isCompleted,
      completionPercent: req.body?.completionPercent,
    });

    const update = {
      schoolId,
      campusId: campusId || null,
      lessonPlanId: plan._id,
      classId: plan.classId,
      sectionId: plan.sectionId,
      teacherId: plan.teacherId,
      subjectId: plan.subjectId,
      className: plan.className || '',
      sectionName: plan.sectionName || '',
      teacherName: plan.teacherName || 'Teacher',
      subject: plan.subject || '',
      title: plan.title || '',
      date: dayDate,
      status: normalized.status,
      isCompleted: normalized.isCompleted,
      completionPercent: normalized.completionPercent,
      remarks: String(req.body?.remarks || '').trim(),
    };

    const completion = await LessonPlanCompletion.findOneAndUpdate(
      { schoolId, campusId: campusId || null, lessonPlanId: plan._id, date: dayDate },
      { $set: update },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.status(201).json({ message: 'Status saved', completion });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/teacher/:lessonPlanId/status/:statusId', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const lessonPlanId = req.params?.lessonPlanId;
    const statusId = req.params?.statusId;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: statusId, schoolId, lessonPlanId, teacherId };
    if (campusId) filter.campusId = campusId;
    const existing = await LessonPlanCompletion.findOne(filter);
    if (!existing) return res.status(404).json({ error: 'Status not found' });

    if (req.body?.date) {
      const nextDate = toDayStart(req.body.date);
      if (!nextDate) return res.status(400).json({ error: 'Invalid date' });
      existing.date = nextDate;
    }
    const normalized = normalizeCompletionPayload({
      status: req.body?.status,
      isCompleted: req.body?.isCompleted,
      completionPercent: req.body?.completionPercent,
    });
    existing.status = normalized.status;
    existing.isCompleted = normalized.isCompleted;
    existing.completionPercent = normalized.completionPercent;
    existing.remarks = String(req.body?.remarks || '').trim();
    await existing.save();

    res.json({ message: 'Status updated', completion: existing });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/teacher/:lessonPlanId/status/:statusId', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const lessonPlanId = req.params?.lessonPlanId;
    const statusId = req.params?.statusId;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: statusId, schoolId, lessonPlanId, teacherId };
    if (campusId) filter.campusId = campusId;
    const deleted = await LessonPlanCompletion.findOneAndDelete(filter);
    if (!deleted) return res.status(404).json({ error: 'Status not found' });

    res.json({ message: 'Status deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const buildStudentSessionPlanFilter = async ({ schoolId, campusId, student }) => {
  const activeYear = await AcademicYear.findOne({ schoolId, isActive: true }).select('_id startDate endDate').lean();
  if (!activeYear) return null;
  const campusOr = campusId ? { $or: [{ campusId }, { campusId: null }, { campusId: { $exists: false } }] } : {};

  // Class of the active session: the student's own class if it belongs to it,
  // otherwise the same-named class inside the active session.
  let classDoc = student.classId
    ? await ClassModel.findOne({ _id: student.classId, schoolId }).select('_id academicYearId name').lean()
    : null;
  if (!classDoc || String(classDoc.academicYearId) !== String(activeYear._id)) {
    classDoc = await ClassModel.findOne({
      schoolId,
      name: classNameRegex(normalizeLower(student.grade || classDoc?.name)),
      academicYearId: activeYear._id,
      ...(campusId ? { campusId } : {}),
    }).select('_id').lean();
  }
  if (!classDoc) return null;
  let sectionId = null;
  if (student.sectionId) {
    const own = await Section.findOne({ _id: student.sectionId, schoolId, classId: classDoc._id }).select('_id').lean();
    sectionId = own?._id || null;
  }
  if (!sectionId && student.section) {
    const sectionDoc = await Section.findOne({
      schoolId,
      classId: classDoc._id,
      name: { $regex: '^' + escapeRegex(normalizeLower(student.section)) + '$', $options: 'i' },
    }).select('_id').lean();
    sectionId = sectionDoc?._id || null;
  }
  if (!sectionId) return null;

  const allocations = await TeacherAllocation.find({
    schoolId, classId: classDoc._id, sectionId, subjectId: { $ne: null }, ...campusOr,
  }).select('teacherId subjectId').lean();
  const allocatedPairs = allocations.filter((a) => a.teacherId && a.subjectId)
    .map((a) => ({ teacherId: a.teacherId, subjectId: a.subjectId }));
  if (!allocatedPairs.length) {
    const timetables = await Timetable.find({ schoolId, classId: classDoc._id, sectionId, ...campusOr }).select('entries').lean();
    timetables.forEach((t) => (t.entries || []).forEach((e) => {
      if (e.teacherId && e.subjectId && !e.isBreak) allocatedPairs.push({ teacherId: e.teacherId, subjectId: e.subjectId });
    }));
  }
  if (!allocatedPairs.length) return null;

  const start = activeYear.startDate && toDayStart(activeYear.startDate);
  const end = activeYear.endDate && toDayStart(activeYear.endDate);
  if (end) end.setHours(23, 59, 59, 999);
  return {
    schoolId,
    status: 'published',
    isDraft: false,
    classId: classDoc._id,
    sectionId,
    $or: allocatedPairs,
    ...(campusId ? { campusId } : {}),
    ...(start || end ? { date: { ...(start ? { $gte: start } : {}), ...(end ? { $lte: end } : {}) } } : {}),
  };
};

router.get('/student/status', authStudent, studentSyllabusCache.cache, async (req, res) => {
  try {
    logStudentPortalEvent(req, {
      feature: 'lesson_plan_status',
      action: 'lesson_plan_status.fetch',
      targetType: 'student',
      targetId: req.user?.id,
      fromDate: req.query?.fromDate || undefined,
      toDate: req.query?.toDate || undefined,
    });
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const studentId = req.user?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!studentId) return res.status(400).json({ error: 'studentId is required' });

    const studentFilter = { _id: studentId, schoolId };
    if (campusId) studentFilter.campusId = campusId;
    // This route only needs placement fields. Projecting them explicitly keeps
    // unrelated encrypted PII out of the query result, so curriculum reads do
    // not depend on the student-data decryption path.
    const student = await StudentUser.findOne(studentFilter)
      .select('classId sectionId grade section')
      .lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });

    // Active session + allocated teachers + published plans only
    const planFilter = await buildStudentSessionPlanFilter({ schoolId, campusId, student });
    if (!planFilter) {
      logStudentPortalEvent(req, {
        feature: 'lesson_plan_status',
        action: 'lesson_plan_status.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'student',
        targetId: studentId,
        resultCount: 0,
      });
      return res.json([]);
    }
    const dateRange = { ...planFilter.date };
    const from = toDayStart(req.query?.fromDate);
    const to = toDayStart(req.query?.toDate);
    if (to) to.setHours(23, 59, 59, 999);
    if (from && (!dateRange.$gte || from > dateRange.$gte)) dateRange.$gte = from;
    if (to && (!dateRange.$lte || to < dateRange.$lte)) dateRange.$lte = to;
    if (Object.keys(dateRange).length) planFilter.date = dateRange;

    const plans = await LessonPlan.find(planFilter).sort({ date: -1, createdAt: -1 }).lean();
    if (!plans.length) {
      logStudentPortalEvent(req, {
        feature: 'lesson_plan_status',
        action: 'lesson_plan_status.fetch',
        outcome: 'success',
        statusCode: 200,
        targetType: 'student',
        targetId: studentId,
        resultCount: 0,
      });
      return res.json([]);
    }

    const planIds = plans.map((plan) => plan._id);
    const statusFilter = { schoolId, lessonPlanId: { $in: planIds } };
    if (campusId) statusFilter.campusId = campusId;
    if (planFilter.date) statusFilter.date = planFilter.date;

    const statuses = await LessonPlanCompletion.find(statusFilter).sort({ date: -1, createdAt: -1 }).lean();
    const planById = new Map(plans.map((plan) => [String(plan._id), plan]));
    // Textbook chapter each lesson belongs to (Chapter N — "Computer Basics"), so students can see progress chapter-wise
    const chapterMetaOf = (plan) => {
      const first = Array.isArray(plan?.plannerContent?.chapters) ? plan.plannerContent.chapters[0] : null;
      const unitNumber = Number(first?.unitNumber) > 0 ? Math.floor(Number(first.unitNumber)) : null;
      return {
        unitNumber,
        unitTitle: String(first?.unitTitle || '').trim(),
        lessonTitle: String(first?.title || plan?.title || '').trim(),
        planCreatedAt: plan?.createdAt || null,
        // Chapters in this plan (e.g. "Computer Basics") with their topics
        // (e.g. "Introduction to Computers"), in the teacher's order.
        plannerChapters: (Array.isArray(plan?.plannerContent?.chapters) ? plan.plannerContent.chapters : [])
          .map((ch) => ({
            title: String(ch?.title || '').trim(),
            unitNumber: Number(ch?.unitNumber) > 0 ? Math.floor(Number(ch.unitNumber)) : null,
            topics: (Array.isArray(ch?.topics) ? ch.topics : []).map((t) => String(t?.title || '').trim()).filter(Boolean),
          }))
          .filter((ch) => ch.title),
      };
    };
    const statusKeySet = new Set(
      statuses.map((row) => `${String(row.lessonPlanId)}::${toDayStart(row.date)?.toISOString() || ''}`)
    );

    const defaultPending = plans
      .map((plan) => {
        const date = toDayStart(plan.date);
        const key = `${String(plan._id)}::${date?.toISOString() || ''}`;
        if (!date || statusKeySet.has(key)) return null;
        return {
          _id: `pending-${plan._id}-${date.toISOString()}`,
          lessonPlanId: plan._id,
          title: plan.title,
          subject: plan.subject,
          className: plan.className,
          sectionName: plan.sectionName,
          teacherName: plan.teacherName,
          ...chapterMetaOf(plan),
          date,
          status: 'pending',
          isCompleted: false,
          completionPercent: 0,
          remarks: '',
        };
      })
      .filter(Boolean);

    const normalizedStatuses = statuses.map((row) => {
      const plan = planById.get(String(row.lessonPlanId));
      return {
        ...row,
        title: row.title || plan?.title || '',
        subject: row.subject || plan?.subject || '',
        className: row.className || plan?.className || '',
        sectionName: row.sectionName || plan?.sectionName || '',
        teacherName: row.teacherName || plan?.teacherName || 'Teacher',
        ...chapterMetaOf(plan),
      };
    });

    const data = [...normalizedStatuses, ...defaultPending].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
    res.json(data);
    logStudentPortalEvent(req, {
      feature: 'lesson_plan_status',
      action: 'lesson_plan_status.fetch',
      outcome: 'success',
      statusCode: 200,
      targetType: 'student',
      targetId: studentId,
      resultCount: data.length,
    });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'lesson_plan_status',
      action: 'lesson_plan_status.fetch',
      statusCode: 500,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    res.status(500).json({ error: err.message });
  }
});

router.post('/teacher/generate-tryout', authTeacher, async (req, res) => {
  try {
    const { subject, chapterTitle, topic, subTopic } = req.body;
    const schoolId = resolveSchoolId(req);

    const aiResponse = await axios.post(
      `${AI_SERVICE_URL}/generate/tutor`,
      {
        mode: 'quiz',
        subject: normalizeString(subject) || 'General',
        topic: normalizeString(topic) || normalizeString(subTopic) || 'General',
        subTopic: normalizeString(subTopic) || null,
        chapterTitle: normalizeString(chapterTitle) || null,
        schoolId: schoolId ? String(schoolId) : null,
      },
      { timeout: 120000 }
    );

    return res.json({
      success: true,
      content: aiResponse.data?.content || '',
    });
  } catch (err) {
    const status = err?.response?.status || 500;
    const message = err?.response?.data?.detail || err.message || 'AI generation failed';
    return res.status(status).json({ success: false, error: message });
  }
});

router.post('/teacher', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const resolved = await resolvePlanPayload({ schoolId, campusId, payload: req.body, forcedTeacherId: teacherId });
    if (resolved.error) return res.status(resolved.status || 400).json({ error: resolved.error });

    const draftId = req.body?.draftId;

    let plan;
    let updatedExistingPlan = false;
    if (draftId) {
      const filter = { _id: draftId, schoolId, teacherId, isDraft: true };
      if (campusId) filter.campusId = campusId;

      const existingDraft = await LessonPlan.findOne(filter);
      if (existingDraft) {
        Object.assign(existingDraft, resolved.data, {
          isDraft: false,
          status: 'published',
          publishedAt: new Date()
        });
        await existingDraft.save();
        plan = existingDraft;
      } else {
        plan = await LessonPlan.create({
          schoolId,
          campusId: campusId || null,
          ...resolved.data,
          isDraft: false,
          status: 'published',
          publishedAt: new Date()
        });
      }
    } else {
      const existingPublishedFilter = {
        schoolId,
        teacherId,
        classId: resolved.data.classId,
        sectionId: resolved.data.sectionId,
        subjectId: resolved.data.subjectId,
        title: { $regex: `^${escapeRegex(resolved.data.title)}$`, $options: 'i' },
        status: 'published',
        isDraft: false,
      };
      if (campusId) existingPublishedFilter.campusId = campusId;

      const existingPublishedPlan = await LessonPlan.findOne(existingPublishedFilter).sort({ updatedAt: -1 });
      if (existingPublishedPlan) {
        Object.assign(existingPublishedPlan, resolved.data, {
          status: 'published',
          isDraft: false,
          publishedAt: existingPublishedPlan.publishedAt || new Date(),
          publishedBy: existingPublishedPlan.publishedBy || teacherId,
        });
        await existingPublishedPlan.save();
        plan = existingPublishedPlan;
        updatedExistingPlan = true;
      } else {
        plan = await LessonPlan.create({
          schoolId,
          campusId: campusId || null,
          ...resolved.data,
          isDraft: false,
          status: 'published',
          publishedAt: new Date()
        });
      }
    }

    let publishResult = null;
    try {
      publishResult = await publishPlanSmartLearningArtifacts({ schoolId, campusId, plan });
    } catch (publishError) {
      // The lesson plan itself is already saved at this point. Smart Learning/
      // vector enrichment is best-effort and must not turn a successful teacher
      // submission into a false HTTP 500 (see PUT /teacher/:id for the same fix).
      console.error('[lesson-plan] post-create enrichment failed', {
        lessonPlanId: String(plan._id),
        error: publishError?.message || publishError,
      });
    }

    res.status(updatedExistingPlan ? 200 : 201).json({
      message: updatedExistingPlan ? 'Lesson plan updated' : 'Lesson plan created',
      plan,
      publishedCount: publishResult?.publishedCount || 0,
      vectorIndexedAttachmentCount: publishResult?.vectorIndexedAttachmentCount || 0,
      vectorFailedAttachmentCount: publishResult?.vectorFailedAttachmentCount || 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/teacher/:id', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: id, schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const existing = await LessonPlan.findOne(filter);
    if (!existing) return res.status(404).json({ error: 'Lesson plan not found' });
    const wasPublished = existing.status === 'published' && existing.isDraft === false;

    const resolved = await resolvePlanPayload({ schoolId, campusId, payload: req.body, forcedTeacherId: teacherId });
    if (resolved.error) return res.status(resolved.status || 400).json({ error: resolved.error });

    Object.assign(existing, resolved.data);
    if (wasPublished) {
      existing.status = 'published';
      existing.isDraft = false;
      existing.publishedAt = existing.publishedAt || new Date();
      existing.publishedBy = existing.publishedBy || teacherId;
    }
    await existing.save();

    let publishResult = null;
    if (wasPublished) {
      try {
        publishResult = await publishPlanSmartLearningArtifacts({ schoolId, campusId, plan: existing });
      } catch (publishError) {
        // The lesson plan and its student-portal publication are already saved
        // at this point. Smart Learning/vector enrichment is best-effort and
        // must not turn a successful teacher update into a false HTTP 500.
        console.error('[lesson-plan] post-publish enrichment failed', {
          lessonPlanId: String(existing._id),
          error: publishError?.message || publishError,
        });
      }
    }

    res.json({
      message: wasPublished ? 'Lesson plan updated and republished to Smart Learning' : 'Lesson plan updated',
      plan: existing,
      publishedCount: publishResult?.publishedCount || 0,
      vectorIndexedAttachmentCount: publishResult?.vectorIndexedAttachmentCount || 0,
      vectorFailedAttachmentCount: publishResult?.vectorFailedAttachmentCount || 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/teacher/:id/publish', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: id, schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const plan = await LessonPlan.findOne(filter);
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });

    let publishResult = null;
    try {
      publishResult = await publishPlanSmartLearningArtifacts({ schoolId, campusId, plan });
    } catch (publishError) {
      // Smart Learning/vector enrichment is best-effort — the plan should still
      // be marked published even if this step fails (see PUT /teacher/:id).
      console.error('[lesson-plan] publish enrichment failed', {
        lessonPlanId: String(plan._id),
        error: publishError?.message || publishError,
      });
    }

    plan.status = 'published';
    plan.publishedAt = new Date();
    plan.publishedBy = teacherId;
    plan.publishedVersion = (Number(plan.publishedVersion) || 0) + 1;
    await plan.save();

    res.json({
      message: 'Lesson plan published to Smart Learning',
      plan,
      publishedCount: publishResult?.publishedCount || 0,
      vectorIndexedAttachmentCount: publishResult?.vectorIndexedAttachmentCount || 0,
      vectorFailedAttachmentCount: publishResult?.vectorFailedAttachmentCount || 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/teacher/:id/publish-subtopic', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const { chapterIndex, topicIndex, subTopicIndex, publishPracticePaper = true } = req.body || {};
    if (![chapterIndex, topicIndex, subTopicIndex].every((v) => Number.isInteger(v) && v >= 0)) {
      return res.status(400).json({ error: 'chapterIndex, topicIndex and subTopicIndex must be non-negative integers' });
    }

    const filter = { _id: id, schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const plan = await LessonPlan.findOne(filter).lean();
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });

    const planner = sanitizePlannerContent(plan.plannerContent);
    const chapter = planner?.chapters?.[chapterIndex];
    const topic = chapter?.topics?.[topicIndex];
    const subTopic = topic?.subTopics?.[subTopicIndex];

    if (!chapter || !topic || !subTopic) {
      return res.status(404).json({ error: 'Subtopic not found in planner content' });
    }

    const artifacts = await publishSmartLearningArtifacts({
      schoolId,
      campusId,
      plan,
      chapter,
      topic,
      subTopic,
      chapterIndex,
      topicIndex,
      subTopicIndex,
      publishAssignment: true,
      publishPracticePaper,
    });

    return res.status(201).json({
      message: 'Published to student portal',
      ...artifacts,
      material: artifacts.materials?.[0] || null,
      paper: artifacts.paper || null,
      assignment: artifacts.assignment || null,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.delete('/teacher/:id', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    const id = req.params?.id;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const filter = { _id: id, schoolId, teacherId };
    if (campusId) filter.campusId = campusId;

    const deleted = await LessonPlan.findOneAndDelete(filter);
    if (!deleted) return res.status(404).json({ error: 'Lesson plan not found' });

    res.json({ message: 'Lesson plan deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/teacher/smart-learning/chapter', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const { classId, sectionId, subjectId, chapterTitle, lessonPlanId } = req.body || {};
    const title = normalizeString(chapterTitle);
    const planId = normalizeString(lessonPlanId);
    if (!classId || !sectionId || !subjectId || (!title && !planId)) {
      return res.status(400).json({ error: 'classId, sectionId, subjectId and chapterTitle or lessonPlanId are required' });
    }
    if (planId && !mongoose.Types.ObjectId.isValid(planId)) {
      return res.status(400).json({ error: 'lessonPlanId is invalid' });
    }

    const planFilter = {
      schoolId,
      teacherId,
      classId,
      sectionId,
      subjectId,
      status: 'published',
      isDraft: false,
    };
    if (campusId) planFilter.campusId = campusId;
    const plans = await LessonPlan.find(planFilter);
    const matchingPlans = plans.filter((plan) => {
      if (planId && String(plan._id) === planId) return true;
      if (!title) return false;
      const planner = sanitizePlannerContent(plan.plannerContent);
      return (planner.chapters || []).some((chapter) => normalizeLower(chapter?.title) === normalizeLower(title));
    });

    if (!matchingPlans.length) {
      return res.json({
        message: 'No published student chapter matched this title',
        archivedPlans: 0,
        updatedPlans: 0,
        archivedMaterials: 0,
        archivedPapers: 0,
        hiddenAssignments: 0,
      });
    }

    const matchingPlanIds = matchingPlans.map((plan) => plan._id);
    const artifactFilter = {
      schoolId,
      teacherId,
      sourceLessonPlanId: { $in: matchingPlanIds },
    };
    if (title) {
      artifactFilter.chapterTitle = { $regex: `^${escapeRegex(title)}$`, $options: 'i' };
    }
    if (campusId) artifactFilter.campusId = campusId;

    const [materialResult, paperResult, assignmentResult] = await Promise.all([
      TeachingMaterial.updateMany(artifactFilter, { $set: { status: 'archived', publishedForStudentPortal: false } }),
      PracticePaper.updateMany(artifactFilter, { $set: { status: 'archived', publishedForStudentPortal: false } }),
      Assignment.updateMany(artifactFilter, { $set: { status: 'draft', publishedForStudentPortal: false } }),
    ]);

    let archivedPlans = 0;
    let updatedPlans = 0;
    for (const plan of matchingPlans) {
      const planner = sanitizePlannerContent(plan.plannerContent);
      const shouldArchiveWholePlan = String(plan._id) === planId && (planner.chapters || []).length <= 1;
      const remainingChapters = shouldArchiveWholePlan
        ? []
        : title
          ? (planner.chapters || []).filter((chapter) => normalizeLower(chapter?.title) !== normalizeLower(title))
          : [];

      if (!remainingChapters.length) {
        plan.status = 'archived';
        plan.isDraft = false;
        plan.publishedForStudentPortal = false;
        archivedPlans += 1;
      } else {
        plan.plannerContent = { ...planner, chapters: remainingChapters };
        if (Array.isArray(plan.rawChapters)) {
          plan.rawChapters = plan.rawChapters.filter((chapter) => normalizeLower(chapter?.title) !== normalizeLower(title));
        }
        updatedPlans += 1;
      }
      await plan.save();
    }

    res.json({
      message: 'Chapter unpublished from Smart Learning',
      archivedPlans,
      updatedPlans,
      archivedMaterials: materialResult.modifiedCount || 0,
      archivedPapers: paperResult.modifiedCount || 0,
      hiddenAssignments: assignmentResult.modifiedCount || 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


router.get('/student/smart-learning-map', authStudent, smartLearningMapCache.cache, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const studentId = req.user?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!studentId) return res.status(400).json({ error: 'studentId is required' });
    if (!mongoose.isValidObjectId(schoolId) || !mongoose.isValidObjectId(studentId)) {
      return res.status(400).json({ error: 'Invalid student or school reference' });
    }

    const studentFilter = { _id: studentId, schoolId };
    if (campusId) studentFilter.campusId = campusId;
    // Do not hydrate sensitive student fields for a curriculum-only response.
    const student = await StudentUser.findOne(studentFilter)
      .select('classId sectionId grade section')
      .lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });

    let classId = student.classId || null;
    let sectionId = student.sectionId || null;
    // Legacy student records store names only. Resolve them within the active
    // session before checking allocations, rather than matching all years.
    if (!classId || !sectionId) {
      const activeYear = await AcademicYear.findOne({ schoolId, isActive: true }).select('_id').lean();
      const classDoc = classId
        ? await ClassModel.findOne({ _id: classId, schoolId }).select('_id').lean()
        : await ClassModel.findOne({
          schoolId,
          name: classNameRegex(normalizeLower(student.grade)),
          ...(activeYear ? { academicYearId: activeYear._id } : {}),
          ...(campusId ? { campusId } : {}),
        }).select('_id').lean();
      if (!classDoc) return res.json({ subjects: [] });
      classId = classDoc._id;
      if (!sectionId) {
        const sectionDoc = await Section.findOne({
          schoolId,
          classId,
          name: { $regex: '^' + escapeRegex(normalizeLower(student.section)) + '$', $options: 'i' },
        }).select('_id').lean();
        sectionId = sectionDoc?._id || null;
      }
    }
    if (!classId || !sectionId) return res.json({ subjects: [] });

    const allocations = await TeacherAllocation.find({
      schoolId,
      classId,
      sectionId,
      subjectId: { $ne: null },
      ...(campusId ? { $or: [{ campusId }, { campusId: null }, { campusId: { $exists: false } }] } : {}),
    }).select('teacherId subjectId').lean();
    const allocatedPairs = allocations.filter((allocation) => allocation.teacherId && allocation.subjectId)
      .map((allocation) => ({ teacherId: allocation.teacherId, subjectId: allocation.subjectId }));
    if (!allocatedPairs.length) {
      const timetables = await Timetable.find({
        schoolId, classId, sectionId,
        ...(campusId ? { $or: [{ campusId }, { campusId: null }, { campusId: { $exists: false } }] } : {}),
      }).select('entries').lean();
      timetables.forEach((timetable) => {
        (timetable.entries || []).forEach((entry) => {
          if (entry.teacherId && entry.subjectId && !entry.isBreak) {
            allocatedPairs.push({ teacherId: entry.teacherId, subjectId: entry.subjectId });
          }
        });
      });
    }
    if (!allocatedPairs.length) return res.json({ subjects: [] });

    const planFilter = {
      schoolId,
      status: 'published',
      isDraft: false,
      $or: allocatedPairs,
    };
    if (campusId) planFilter.campusId = campusId;

    if (classId && sectionId) {
      planFilter.classId = classId;
      planFilter.sectionId = sectionId;
    } else {
      const className = normalizeLower(student.grade);
      const sectionName = normalizeLower(student.section);
      if (!className || !sectionName) return res.json({ subjects: [] });
      planFilter.className = classNameRegex(className);
      planFilter.sectionName = { $regex: '^' + escapeRegex(sectionName) + '$', $options: 'i' };
    }

    const plans = await LessonPlan.find(planFilter).sort({ date: -1, createdAt: -1 }).lean();

    const publishedPlans = plans.filter((plan) => plan.status !== 'draft');
    const planIds = publishedPlans.map((plan) => plan._id);
    const subjectIds = [...new Set(
      publishedPlans
        .map((plan) => String(plan.subjectId || '').trim())
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )];
    const subjectDocs = subjectIds.length
      ? await Subject.find({ schoolId, _id: { $in: subjectIds }, ...(campusId ? { campusId } : {}) }).select('name').lean()
      : [];
    const subjectNameById = new Map(subjectDocs.map((subject) => [String(subject._id), normalizeString(subject.name)]));
    const materialFilter = {
      schoolId,
      status: 'published',
      publishedForStudentPortal: true,
      sourceLessonPlanId: { $in: planIds },
    };
    const paperFilter = {
      schoolId,
      status: 'published',
      publishedForStudentPortal: true,
      sourceLessonPlanId: { $in: planIds },
    };
    const assignmentFilter = {
      schoolId,
      status: 'active',
      publishedForStudentPortal: true,
      sourceLessonPlanId: { $in: planIds },
    };
    const standaloneMaterialFilter = {
      schoolId,
      status: 'published',
      publishedForStudentPortal: true,
      materialType: { $ne: 'folder' },
      chapterTitle: { $exists: true, $ne: '' },
      $or: [
        { sourceLessonPlanId: null },
        { sourceLessonPlanId: { $exists: false } },
      ],
    };
    if (classId && sectionId) {
      standaloneMaterialFilter.classId = classId;
      standaloneMaterialFilter.sectionId = sectionId;
    } else {
      standaloneMaterialFilter.className = planFilter.className;
      standaloneMaterialFilter.sectionName = planFilter.sectionName;
    }
    if (campusId) {
      materialFilter.campusId = campusId;
      paperFilter.campusId = campusId;
      assignmentFilter.campusId = campusId;
      standaloneMaterialFilter.$and = [
        ...(standaloneMaterialFilter.$and || []),
        { $or: [{ campusId }, { campusId: null }, { campusId: { $exists: false } }] },
      ];
    }

    const [materials, papers, assignments, standaloneMaterials] = await Promise.all([
      TeachingMaterial.find(materialFilter).sort({ publishedAt: -1, createdAt: -1 }).lean(),
      PracticePaper.find(paperFilter).sort({ publishedAt: -1, createdAt: -1 }).lean(),
      Assignment.find(assignmentFilter).select('-quizSections').sort({ dueDate: -1, createdAt: -1 }).lean(),
      TeachingMaterial.find(standaloneMaterialFilter).sort({ publishedAt: -1, createdAt: -1 }).lean(),
    ]);

    const makeContentBucket = () => ({
      materials: [],
      assignments: [],
      assessments: [],
    });

    const subjectMap = new Map();
    const seenContentKeys = new Set();

    const getSubjectEntry = (plan) => {
      const subjectId = String(plan.subjectId || '').trim();
      const subjectTitle = subjectNameById.get(subjectId) || normalizeString(plan.subject) || normalizeString(plan.subjectName) || 'Subject';
      const subjectKey = normalizeLower(subjectTitle) || normalizeLower(plan.title);
      const mapKey = subjectId || subjectKey;
      if (!mapKey) return null;
      if (!subjectMap.has(mapKey)) {
        subjectMap.set(mapKey, {
          key: subjectKey,
          subjectId: subjectId || null,
          title: subjectTitle,
          chapters: new Map(),
          topics: new Map(),
          contentMetrics: {
            materials: 0,
            assignments: 0,
            assessments: 0,
          },
        });
      }
      return subjectMap.get(mapKey);
    };

    const getMaterialSubjectEntry = (material) => getSubjectEntry({
      subjectId: material.subjectId,
      subject: material.subjectName,
      subjectName: material.subjectName,
      title: material.subjectName || material.title,
    });

    const getChapterMapKey = (chapter, fallbackTitle = '') => {
      const title = normalizeLower(chapter?.title || fallbackTitle);
      return title || normalizeIdValue(chapter?.id);
    };

    const buildChapterMeta = (plan, chapter = null) => {
      const planDate = plan?.date ? new Date(plan.date) : null;
      const chapterDuration = normalizeString(chapter?.duration);
      const planDuration = normalizeString(plan?.duration);
      const learningObjectives = Array.isArray(plan?.learningObjectives)
        ? plan.learningObjectives.map((item) => normalizeString(item)).filter(Boolean)
        : [];
      const instructionalFlow = Array.isArray(plan?.instructionalFlow)
        ? plan.instructionalFlow.filter((item) => item && typeof item === 'object')
        : [];

      return {
        date: planDate && !Number.isNaN(planDate.getTime()) ? planDate.toISOString() : null,
        day: planDate && !Number.isNaN(planDate.getTime()) ? planDate.toLocaleDateString('en-US', { weekday: 'long' }) : '',
        duration: chapterDuration || planDuration || '',
        learningObjectives,
        instructionalFlow,
        introduction: normalizeString(plan?.introduction) || '',
        explanation: normalizeString(plan?.explanation) || '',
        recap: normalizeString(plan?.recap) || '',
        didYouKnow: normalizeString(plan?.didYouKnow) || '',
        introductionHtml: plan?.introductionHtml || '',
        explanationHtml: plan?.explanationHtml || '',
        recapHtml: plan?.recapHtml || '',
        didYouKnowHtml: plan?.didYouKnowHtml || '',
        unitNumber: Number(chapter?.unitNumber) > 0 ? Math.floor(Number(chapter.unitNumber)) : null,
        unitTitle: normalizeString(chapter?.unitTitle),
        // When several published plans share a chapter, the most recently
        // published/edited one must win (see mergeChapterMeta).
        sourceUpdatedAt: new Date(plan?.updatedAt || plan?.publishedAt || plan?.createdAt || 0).getTime() || 0,
      };
    };

    const mergeChapterMeta = (existingMeta = {}, incomingMeta = {}) => {
      // nextMeta = the newer plan (its text wins), currentMeta = the older one
      // (only fills gaps). Plans arrive newest-first, so without this the
      // OLDEST plan's introduction overwrote a teacher's latest edit.
      const incomingIsNewer = (incomingMeta.sourceUpdatedAt || 0) >= (existingMeta.sourceUpdatedAt || 0);
      const nextMeta = incomingIsNewer ? incomingMeta : existingMeta;
      const currentMeta = incomingIsNewer ? existingMeta : incomingMeta;
      return {
      sourceUpdatedAt: Math.max(existingMeta.sourceUpdatedAt || 0, incomingMeta.sourceUpdatedAt || 0),
      unitNumber: nextMeta.unitNumber || currentMeta.unitNumber || null,
      unitTitle: nextMeta.unitTitle || currentMeta.unitTitle || '',
      date: nextMeta.date || currentMeta.date || null,
      day: nextMeta.day || currentMeta.day || '',
      duration: nextMeta.duration || currentMeta.duration || '',
      learningObjectives: Array.from(new Set([...(currentMeta.learningObjectives || []), ...(nextMeta.learningObjectives || [])])),
      instructionalFlow: Array.isArray(nextMeta.instructionalFlow) && nextMeta.instructionalFlow.length > 0
        ? nextMeta.instructionalFlow
        : (Array.isArray(currentMeta.instructionalFlow) ? currentMeta.instructionalFlow : []),
      introduction: nextMeta.introduction || currentMeta.introduction || '',
      explanation: nextMeta.explanation || currentMeta.explanation || '',
      recap: nextMeta.recap || currentMeta.recap || '',
      didYouKnow: nextMeta.didYouKnow || currentMeta.didYouKnow || '',
      // Formatted copy travels with the text it belongs to.
      introductionHtml: nextMeta.introduction ? (nextMeta.introductionHtml || '') : (currentMeta.introductionHtml || ''),
      explanationHtml: nextMeta.explanation ? (nextMeta.explanationHtml || '') : (currentMeta.explanationHtml || ''),
      recapHtml: nextMeta.recap ? (nextMeta.recapHtml || '') : (currentMeta.recapHtml || ''),
      didYouKnowHtml: nextMeta.didYouKnow ? (nextMeta.didYouKnowHtml || '') : (currentMeta.didYouKnowHtml || ''),
      };
    };

    const ensureChapterTopicSubTopic = (subjectEntry, plan, chapter, topic, subTopic) => {
      const chapterTitle = normalizeString(chapter?.title) || 'Chapter';
      const topicTitle = normalizeString(topic?.title) || 'Topic';
      const subTopicTitle = normalizeString(subTopic?.title) || 'Sub Topic';
      const chapterId = normalizeIdValue(chapter?.id) || chapterTitle.toLowerCase();
      const chapterKey = getChapterMapKey(chapter, chapterTitle) || chapterId;
      const topicId = normalizeIdValue(topic?.id) || topicTitle.toLowerCase();
      // Prefer the title for the exposed/keying id — chapter.id and topic.id
      // are routinely left at the authoring tool's generic default (e.g.
      // "chapter-1"/"topic-1"), which collides across unrelated
      // chapters/topics and breaks both React keys and <select> values.
      const topicKey = topicTitle.toLowerCase() || topicId;
      const subTopicId = normalizeIdValue(subTopic?.id) || subTopicTitle.toLowerCase();

      if (!subjectEntry.chapters.has(chapterKey)) {
        subjectEntry.chapters.set(chapterKey, {
          id: chapterKey,
          title: chapterTitle,
          uploads: [],
          meta: {},
          topics: new Map(),
        });
      }
      const chapterEntry = subjectEntry.chapters.get(chapterKey);
      chapterEntry.meta = mergeChapterMeta(chapterEntry.meta, buildChapterMeta(plan, chapter));

      if (!chapterEntry.topics.has(topicKey)) {
        chapterEntry.topics.set(topicKey, {
          id: topicKey,
          title: topicTitle,
          subtopics: new Map(),
        });
      }
      const topicEntry = chapterEntry.topics.get(topicKey);

      const subjectTopicKey = `${chapterKey}::${topicKey}`;
      if (!subjectEntry.topics.has(subjectTopicKey)) {
        subjectEntry.topics.set(subjectTopicKey, {
          title: topicTitle,
          subtopics: new Set(),
        });
      }

      if (!topicEntry.subtopics.has(subTopicId)) {
        topicEntry.subtopics.set(subTopicId, {
          id: subTopicId,
          title: subTopicTitle,
          worksheetUploads: [],
          ...makeContentBucket(),
        });
      }

      return topicEntry.subtopics.get(subTopicId);
    };

    const attachPublishedContent = (doc, bucketKey) => {
      const plan = publishedPlans.find((item) => String(item._id) === String(doc.sourceLessonPlanId));
      if (!plan) return;
      const planner = sanitizePlannerContent(plan.plannerContent);
      const chapter = (planner.chapters || []).find((item) => normalizeString(item.title) === normalizeString(doc.chapterTitle))
        || (planner.chapters || []).find((item) => normalizeIdValue(item.id) === normalizeIdValue(doc.chapterId));
      const topic = chapter?.topics?.find((item) => normalizeString(item.title) === normalizeString(doc.topicTitle));
      const subTopic = topic?.subTopics?.find((item) => normalizeString(item.title) === normalizeString(doc.subTopicTitle));
      const subjectEntry = getSubjectEntry(plan);
      if (!subjectEntry || !chapter || !topic || !subTopic) return;
      const subTopicEntry = ensureChapterTopicSubTopic(subjectEntry, plan, chapter, topic, subTopic);
      const dedupeKey = [
        String(doc.sourceLessonPlanId || ''),
        bucketKey,
        String(doc.chapterId || ''),
        normalizeString(doc.topicTitle),
        normalizeString(doc.subTopicTitle),
        normalizeString(doc.learningType || doc.materialType || doc.paperType || ''),
      ].join('::');
      if (seenContentKeys.has(dedupeKey)) return;
      seenContentKeys.add(dedupeKey);

      const baseItem = {
        id: String(doc._id),
        title: doc.title || '',
        type: bucketKey,
        learningType: doc.learningType || doc.materialType || doc.paperType || 'note',
        status: doc.status || 'published',
        publishedAt: doc.publishedAt || doc.createdAt || null,
      };

      if (bucketKey === 'materials') {
        subTopicEntry.materials.push({
          ...baseItem,
          content: doc.content || doc.plainTextContent || '',
          attachments: Array.isArray(doc.attachments) ? doc.attachments : [],
          views: doc.views || 0,
          downloads: doc.downloads || 0,
          viewsBy: Array.isArray(doc.viewedBy) ? doc.viewedBy.length : 0,
        });
        subjectEntry.contentMetrics.materials += 1;
      } else if (bucketKey === 'assignments') {
        subTopicEntry.assignments.push({
          ...baseItem,
          description: doc.description || '',
          dueDate: doc.dueDate || null,
          marks: doc.marks || 0,
          attachments: Array.isArray(doc.attachments) ? doc.attachments : [],
          submissions: Array.isArray(doc.submissions) ? doc.submissions.length : 0,
        });
        subjectEntry.contentMetrics.assignments += 1;
      } else if (bucketKey === 'assessments') {
        subTopicEntry.assessments.push({
          ...baseItem,
          description: doc.description || '',
          duration: doc.duration || 0,
          totalQuestions: doc.totalQuestions || 0,
          attempts: doc.totalAttempts || 0,
          averageScore: doc.averageScore || 0,
        });
        subjectEntry.contentMetrics.assessments += 1;
      }
    };

    // A single malformed lesson-plan / material record must not 500 the whole
    // map — skip it, log it, keep building the rest.
    const safeForEach = (list, label, fn) => {
      (Array.isArray(list) ? list : []).forEach((item) => {
        try {
          fn(item);
        } catch (loopErr) {
          logStudentPortalError(req, {
            feature: 'smart_learning_map',
            action: `smart_learning_map.${label}`,
            err: loopErr,
            targetType: 'student',
            targetId: studentId,
            meta: { recordId: String(item?._id || '') },
          });
        }
      });
    };

    safeForEach(materials, 'material', (doc) => attachPublishedContent(doc, 'materials'));
    safeForEach(assignments, 'assignment', (doc) => attachPublishedContent(doc, 'assignments'));
    safeForEach(papers, 'paper', (doc) => attachPublishedContent(doc, 'assessments'));

    safeForEach(standaloneMaterials, 'standalone_material', (material) => {
      const subjectEntry = getMaterialSubjectEntry(material);
      if (!subjectEntry) return;
      const chapterTitle = normalizeString(material.chapterTitle || material.chapterId);
      if (!chapterTitle) return;
      const chapterId = normalizeIdValue(material.chapterId) || chapterTitle.toLowerCase();
      const chapterKey = getChapterMapKey({ id: chapterId, title: chapterTitle }, chapterTitle) || chapterId;
      const topicTitle = normalizeString(material.topicTitle) || chapterTitle;
      const topicId = normalizeIdValue(material.topicTitle) || topicTitle.toLowerCase();
      const subTopicTitle = normalizeString(material.subTopicTitle) || 'Uploaded Materials';
      const subTopicId = normalizeIdValue(material.subTopicTitle) || subTopicTitle.toLowerCase();

      if (!subjectEntry.chapters.has(chapterKey)) {
        subjectEntry.chapters.set(chapterKey, {
          id: chapterId,
          title: chapterTitle,
          uploads: [],
          meta: {},
          topics: new Map(),
        });
      }

      const chapterEntry = subjectEntry.chapters.get(chapterKey);
      if (!chapterEntry.topics.has(topicId)) {
        chapterEntry.topics.set(topicId, {
          id: topicId,
          title: topicTitle,
          subtopics: new Map(),
        });
      }

      if (!subjectEntry.topics.has(topicId)) {
        subjectEntry.topics.set(topicId, {
          title: topicTitle,
          subtopics: new Set(),
          tryoutSections: [],
        });
      }
      subjectEntry.topics.get(topicId).subtopics.add(subTopicTitle);

      const topicEntry = chapterEntry.topics.get(topicId);
      if (!topicEntry.subtopics.has(subTopicId)) {
        topicEntry.subtopics.set(subTopicId, {
          id: subTopicId,
          title: subTopicTitle,
          worksheetUploads: [],
          ...makeContentBucket(),
        });
      }

      const subTopicEntry = topicEntry.subtopics.get(subTopicId);
      const dedupeKey = ['standalone-material', String(material._id || '')].join('::');
      if (seenContentKeys.has(dedupeKey)) return;
      seenContentKeys.add(dedupeKey);
      subTopicEntry.materials.push({
        id: String(material._id),
        title: material.title || '',
        type: 'materials',
        learningType: material.learningType || material.materialType || 'note',
        status: material.status || 'published',
        publishedAt: material.publishedAt || material.createdAt || null,
        content: material.content || material.plainTextContent || '',
        attachments: Array.isArray(material.attachments) ? material.attachments : [],
        views: material.views || 0,
        downloads: material.downloads || 0,
        viewsBy: Array.isArray(material.viewedBy) ? material.viewedBy.length : 0,
      });
      subjectEntry.contentMetrics.materials += 1;
    });

    safeForEach(publishedPlans, 'plan', (plan) => {
      const subjectEntry = getSubjectEntry(plan);
      if (!subjectEntry) return;
      const planner = sanitizePlannerContent(plan.plannerContent);
      (planner.chapters || []).forEach((chapter) => {
        const chapterId = normalizeIdValue(chapter.id) || normalizeString(chapter.title).toLowerCase();
        const chapterKey = getChapterMapKey(chapter) || chapterId;
        if (!subjectEntry.chapters.has(chapterKey)) {
          subjectEntry.chapters.set(chapterKey, {
            // Teachers routinely leave chapter.id at the generator's default
            // (e.g. "chapter-1"), so it repeats across every chapter in the
            // subject. Expose chapterKey (title-based, already unique per
            // chapter) instead, or the frontend's <select> options collide
            // on value and only the first chapter with that id is pickable.
            id: chapterKey,
            title: normalizeString(chapter.title) || 'Chapter',
            uploads: [],
            topics: new Map(),
          });
        }
        const chapterEntry = subjectEntry.chapters.get(chapterKey);
        chapterEntry.meta = mergeChapterMeta(chapterEntry.meta, buildChapterMeta(plan, chapter));
        // Keep an authoritative upload list from the most recently saved plan.
        // The historical topic/material map below may contain older publications.
        const attachmentVersion = new Date(plan.updatedAt || plan.createdAt || plan.date || 0).getTime();
        if (chapterEntry.attachmentVersion === undefined || attachmentVersion > chapterEntry.attachmentVersion) {
          chapterEntry.attachmentVersion = attachmentVersion;
          chapterEntry.teacherName = normalizeString(plan.teacherName);
          const currentAttachments = normalizeStringList(plan.materialsNeeded).map((item) => parseResourceRef(item));
          (chapter.topics || []).forEach((topic) => {
            (topic.subTopics || []).forEach((sub) => {
              normalizeStringList(sub.worksheets).forEach((item) => {
                currentAttachments.push({ ...parseResourceRef(item), bucket: 'Worksheet' });
              });
              normalizeStringList(sub.studyMaterials).forEach((item) => {
                currentAttachments.push({ ...parseResourceRef(item), bucket: 'Article Reference' });
              });
            });
          });
          chapterEntry.currentAttachments = currentAttachments.filter((item) => item.url).map((item, index) => ({
            ...item,
            id: `current-attachment-${plan._id}-${index}`,
          }));
        }
        const planUploads = normalizeStringList(plan.materialsNeeded).map((item, index) => {
          const resource = parseResourceRef(item);
          return {
            id: `plan-upload-${chapterId}-${index + 1}`,
            title: resource.title,
            type: inferAttachmentType(resource.url || resource.title),
            bucket: resource.bucket || 'Uploaded Material',
            url: resource.url,
          };
        });
        if (planUploads.length > 0) {
          const existingUploadTitles = new Set((chapterEntry.uploads || []).map((item) => normalizeLower(item.title)));
          planUploads.forEach((upload) => {
            if (!existingUploadTitles.has(normalizeLower(upload.title))) {
              chapterEntry.uploads.push(upload);
              existingUploadTitles.add(normalizeLower(upload.title));
            }
          });
        }
        (chapter.topics || []).forEach((topic) => {
          const topicId = normalizeIdValue(topic.id) || normalizeString(topic.title).toLowerCase();
          // Same default-id collision as chapters: prefer the topic's own
          // title for the key/exposed id so two topics sharing the raw
          // "topic-1" default (within this chapter, or across chapters)
          // don't merge into one entry or collide as <select> values.
          const topicKey = normalizeString(topic.title).toLowerCase() || topicId;
          if (!chapterEntry.topics.has(topicKey)) {
            chapterEntry.topics.set(topicKey, {
              id: topicKey,
              title: normalizeString(topic.title) || 'Topic',
              subtopics: new Map(),
            });
          }
          const subjectTopicKey = `${chapterKey}::${topicKey}`;
          if (!subjectEntry.topics.has(subjectTopicKey)) {
            subjectEntry.topics.set(subjectTopicKey, {
              title: normalizeString(topic.title) || 'Topic',
              subtopics: new Set(),
              tryoutSections: [],
            });
          }
          const topicEntry = subjectEntry.topics.get(subjectTopicKey);
          if (!Array.isArray(topicEntry.tryoutSections)) topicEntry.tryoutSections = [];
          if (!Array.isArray(topicEntry.labExperiments)) topicEntry.labExperiments = [];
          const chapterTopicEntry = chapterEntry.topics.get(topicKey);
          (topic.subTopics || []).forEach((sub) => {
            const subTitle = normalizeString(sub.title);
            if (subTitle) topicEntry.subtopics.add(subTitle);
            const subTopicId = normalizeIdValue(sub.id) || subTitle.toLowerCase();
            const worksheetUploads = normalizeStringList(sub.worksheets).map((item, uploadIndex) => {
              const resource = parseResourceRef(item);
              return {
                id: `worksheet-${subTopicId}-${uploadIndex + 1}`,
                title: resource.title,
                type: inferAttachmentType(resource.url || resource.title),
                url: resource.url,
              };
            });
            if (subTitle && chapterTopicEntry && !chapterTopicEntry.subtopics.has(subTopicId)) {
              chapterTopicEntry.subtopics.set(subTopicId, {
                id: subTopicId,
                title: subTitle,
                worksheetUploads,
                ...makeContentBucket(),
              });
            } else if (subTitle && chapterTopicEntry) {
              const subTopicEntry = chapterTopicEntry.subtopics.get(subTopicId);
              subTopicEntry.worksheetUploads = worksheetUploads;
            }
            if (Array.isArray(sub.labExperiments)) {
              topicEntry.labExperiments.push(...sub.labExperiments.filter((e) => e && typeof e === 'object'));
            }
            if (Array.isArray(sub.tryoutSections)) {
              topicEntry.tryoutSections.push(...sub.tryoutSections);
            }
          });
        });
      });
    });

    const subjects = Array.from(subjectMap.values()).map((subject) => ({
      key: subject.key,
      subjectId: subject.subjectId,
      title: subject.title,
      // Standalone/older teaching materials can create map entries, but only
      // chapters backed by a published plan belong in the course chapter list.
      chapters: Array.from(subject.chapters.values())
        .filter((chapter) => Array.isArray(chapter.currentAttachments))
        .map((chapter) => ({
        id: chapter.id,
        title: chapter.title,
        meta: chapter.meta || {},
        uploads: chapter.uploads || [],
        currentAttachments: chapter.currentAttachments,
        teacherName: chapter.teacherName || '',
        topics: Array.from(chapter.topics.values()).map((topic) => ({
          id: topic.id,
          title: topic.title,
          subtopics: Array.from(topic.subtopics.values()).map((subtopic) => ({
            id: subtopic.id,
            title: subtopic.title,
            worksheetUploads: subtopic.worksheetUploads || [],
            materials: subtopic.materials || [],
            assignments: subtopic.assignments || [],
            assessments: subtopic.assessments || [],
          })),
        })),
      })),
      topics: Array.from(subject.topics.values()).map((topic) => ({
        title: topic.title,
        subtopics: Array.from(topic.subtopics),
        tryoutSections: topic.tryoutSections,
        labExperiments: topic.labExperiments || [],
      })),
    }));

    // Keep the subject summary consistent with the published chapter list.
    // Carry over the teacher's tryout questions collected above (keyed by
    // topic title) — rebuilding the list must not drop them, or students get
    // an empty Practice → Tryout tab.
    subjects.forEach((subject) => {
      const tryoutsByTopic = new Map();
      const labsByTopic = new Map();
      subject.topics.forEach((topic) => {
        const key = normalizeLower(topic.title);
        if (Array.isArray(topic.labExperiments) && topic.labExperiments.length) {
          labsByTopic.set(key, [...(labsByTopic.get(key) || []), ...topic.labExperiments]);
        }
        if (!Array.isArray(topic.tryoutSections) || !topic.tryoutSections.length) return;
        tryoutsByTopic.set(key, [...(tryoutsByTopic.get(key) || []), ...topic.tryoutSections]);
      });
      subject.topics = subject.chapters.flatMap((chapter) => chapter.topics.map((topic) => ({
        title: topic.title,
        subtopics: topic.subtopics.map((subtopic) => subtopic.title).filter(Boolean),
        tryoutSections: tryoutsByTopic.get(normalizeLower(topic.title)) || [],
        labExperiments: labsByTopic.get(normalizeLower(topic.title)) || [],
      })));
    });
    await resolveSmartLearningLinks(subjects);

    return res.json({ subjects });
  } catch (err) {
    logStudentPortalError(req, {
      feature: 'smart_learning_map',
      action: 'smart_learning_map.fetch',
      statusCode: 500,
      err,
      targetType: 'student',
      targetId: req.user?.id,
    });
    return res.status(500).json({ error: 'Unable to load learning content' });
  }
});

router.get('/student/smart-learning-overview', authStudent, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const studentId = req.user?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!studentId) return res.status(400).json({ error: 'studentId is required' });

    const studentFilter = { _id: studentId, schoolId };
    if (campusId) studentFilter.campusId = campusId;
    // Do not hydrate sensitive student fields for a curriculum-only response.
    const student = await StudentUser.findOne(studentFilter)
      .select('classId sectionId grade section')
      .lean();
    if (!student) return res.status(404).json({ error: 'Student not found' });

    const classId = student.classId || null;
    const sectionId = student.sectionId || null;
    const scopeFilter = { schoolId, status: 'published', publishedForStudentPortal: true };
    if (campusId) scopeFilter.campusId = campusId;
    const studentScope = {};
    if (classId) studentScope.classId = classId;
    if (sectionId) studentScope.sectionId = sectionId;
    const legacyScope = (!classId || !sectionId) && student.grade && student.section
      ? {
          className: classNameRegex(student.grade),
          sectionName: { $regex: `^${escapeRegex(normalizeLower(student.section))}$`, $options: 'i' },
        }
      : null;

    const [materials, papers, assignments, progress] = await Promise.all([
      TeachingMaterial.find(legacyScope ? { ...scopeFilter, ...legacyScope } : { ...scopeFilter, ...studentScope }).lean(),
      PracticePaper.find(legacyScope ? { ...scopeFilter, ...legacyScope } : { ...scopeFilter, ...studentScope }).lean(),
      Assignment.find({
        schoolId,
        status: 'active',
        publishedForStudentPortal: true,
        ...(campusId ? { campusId } : {}),
        ...(legacyScope ? legacyScope : studentScope),
      }).select('-quizSections').lean(),
      StudentProgress.findOne({ schoolId, studentId }).lean(),
    ]);

    const submissionIds = new Set((progress?.submissions || []).map((item) => String(item.assignmentId || '')).filter(Boolean));
    const completedMaterials = materials.filter((item) => Array.isArray(item.completedBy) && item.completedBy.some((entry) => String(entry.studentId) === String(studentId))).length;
    const viewedMaterials = materials.filter((item) => Array.isArray(item.viewedBy) && item.viewedBy.some((entry) => String(entry.studentId) === String(studentId))).length;
    const completedPapers = papers.filter((item) => Array.isArray(item.studentAttempts) && item.studentAttempts.some((attempt) => String(attempt.studentId) === String(studentId) && attempt.submittedAt)).length;
    const submittedAssignments = assignments.filter((item) => submissionIds.has(String(item._id))).length;
    const totalContent = materials.length + papers.length + assignments.length;
    const completedContent = completedMaterials + completedPapers + submittedAssignments;
    const overallProgress = totalContent > 0 ? Math.round((completedContent / totalContent) * 100) : 0;

    const subjectBuckets = new Map();
    [...materials, ...papers, ...assignments].forEach((item) => {
      const subjectName = normalizeString(item.subjectName || item.subject || '') || 'Subject';
      if (!subjectBuckets.has(subjectName)) {
        subjectBuckets.set(subjectName, {
          subject: subjectName,
          total: 0,
          completed: 0,
        });
      }
      const bucket = subjectBuckets.get(subjectName);
      bucket.total += 1;
      const isCompleted =
        (Array.isArray(item.completedBy) && item.completedBy.some((entry) => String(entry.studentId) === String(studentId))) ||
        (Array.isArray(item.studentAttempts) && item.studentAttempts.some((attempt) => String(attempt.studentId) === String(studentId) && attempt.submittedAt)) ||
        submissionIds.has(String(item._id));
      if (isCompleted) bucket.completed += 1;
    });

    res.json({
      overallProgress,
      learningHours: Math.round(
        materials.reduce((sum, item) => {
          const view = Array.isArray(item.viewedBy)
            ? item.viewedBy.find((entry) => String(entry.studentId) === String(studentId))
            : null;
          return sum + Number(view?.timeSpent || 0);
        }, 0) / 3600 * 100
      ) / 100,
      completedChapters: materials.length + papers.length + assignments.length > 0 ? Array.from(new Set([
        ...materials.filter((item) => Array.isArray(item.completedBy) && item.completedBy.some((entry) => String(entry.studentId) === String(studentId))).map((item) => item.chapterTitle || item.chapterId || ''),
        ...papers.filter((item) => Array.isArray(item.studentAttempts) && item.studentAttempts.some((attempt) => String(attempt.studentId) === String(studentId) && attempt.submittedAt)).map((item) => item.chapterTitle || item.chapterId || ''),
        ...assignments.filter((item) => submissionIds.has(String(item._id))).map((item) => item.chapterTitle || item.chapterId || ''),
      ].filter(Boolean))).length : 0,
      pendingChapters: Math.max(0, materials.length + papers.length + assignments.length - completedContent),
      assignmentStatus: {
        total: assignments.length,
        submitted: submittedAssignments,
        pending: Math.max(0, assignments.length - submittedAssignments),
      },
      assessmentScores: papers.map((item) => ({
        id: String(item._id),
        title: item.title || '',
        averageScore: Number(item.averageScore || 0),
        attempts: Number(item.totalAttempts || 0),
      })),
      subjectProgress: Array.from(subjectBuckets.values()).map((bucket) => ({
        ...bucket,
        progress: bucket.total > 0 ? Math.round((bucket.completed / bucket.total) * 100) : 0,
      })),
      contentTotals: {
        materials: materials.length,
        assessments: papers.length,
        assignments: assignments.length,
      },
      viewedMaterials,
      completedMaterials,
      completedAssessments: completedPapers,
      submittedAssignments,
      subjects: Array.from(subjectBuckets.values()).map((bucket) => ({
        key: normalizeLower(bucket.subject),
        title: bucket.subject,
        total: bucket.total,
        completed: bucket.completed,
        progress: bucket.total > 0 ? Math.round((bucket.completed / bucket.total) * 100) : 0,
      })),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/teacher/smart-learning-analytics', authTeacher, async (req, res) => {
  try {
    const schoolId = resolveSchoolId(req);
    const campusId = resolveCampusId(req);
    const teacherId = req.user?.id || req.teacher?.id || null;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });
    if (!teacherId) return res.status(400).json({ error: 'teacherId is required' });

    const scopeFilter = {
      schoolId,
      teacherId,
      status: 'published',
      publishedForStudentPortal: true,
    };
    if (campusId) scopeFilter.campusId = campusId;

    const [plans, materials, papers, assignments, progressDocs] = await Promise.all([
      LessonPlan.find({
        schoolId,
        teacherId,
        status: 'published',
        ...(campusId ? { campusId } : {}),
      }).lean(),
      TeachingMaterial.find(scopeFilter).lean(),
      PracticePaper.find(scopeFilter).lean(),
      Assignment.find({
        schoolId,
        teacherId,
        status: 'active',
        publishedForStudentPortal: true,
        ...(campusId ? { campusId } : {}),
      }).lean(),
      StudentProgress.find({ schoolId }).select('studentId submissions progressMetrics').lean(),
    ]);

    const totalViews = materials.reduce((sum, item) => sum + Number(item.views || 0), 0);
    const totalDownloads = materials.reduce((sum, item) => sum + Number(item.downloads || 0), 0);
    const materialCompletion = materials.reduce((sum, item) => sum + (Array.isArray(item.completedBy) ? item.completedBy.length : 0), 0);
    const assessmentAttempts = papers.reduce((sum, item) => sum + Number(item.totalAttempts || 0), 0);
    const averageAssessmentScore = papers.length > 0
      ? Math.round(papers.reduce((sum, item) => sum + Number(item.averageScore || 0), 0) / papers.length)
      : 0;
    const studentIdsReached = new Set();
    materials.forEach((item) => (item.viewedBy || []).forEach((entry) => studentIdsReached.add(String(entry.studentId))));
    materials.forEach((item) => (item.completedBy || []).forEach((entry) => studentIdsReached.add(String(entry.studentId))));
    papers.forEach((item) => (item.studentAttempts || []).forEach((entry) => studentIdsReached.add(String(entry.studentId))));
    progressDocs.forEach((doc) => (doc.submissions || []).forEach((submission) => studentIdsReached.add(String(submission.studentId || doc.studentId || ''))));

    const chapterTitles = new Set([
      ...plans.map((plan) => String(plan.title || '').trim()).filter(Boolean),
      ...materials.map((item) => String(item.chapterTitle || '').trim()).filter(Boolean),
      ...papers.map((item) => String(item.chapterTitle || '').trim()).filter(Boolean),
      ...assignments.map((item) => String(item.chapterTitle || '').trim()).filter(Boolean),
    ]);

    res.json({
      contentMetrics: {
        totalChapters: chapterTitles.size,
        totalNotes: materials.filter((item) => item.learningType === 'note').length,
        totalPDFs: materials.filter((item) => item.learningType === 'pdf').length,
        totalPPTs: materials.filter((item) => item.learningType === 'ppt').length,
        totalVideos: materials.filter((item) => item.learningType === 'video').length,
        totalAssignments: assignments.length,
        totalAssessments: papers.length,
      },
      engagement: {
        studentsReached: studentIdsReached.size,
        contentViews: totalViews,
        averageCompletionPercent: materials.length + papers.length + assignments.length > 0
          ? Math.round(((materialCompletion + assessmentAttempts + assignments.length) / (materials.length + papers.length + assignments.length)) * 100)
          : 0,
        learningHours: Math.round((materials.reduce((sum, item) => {
          const seconds = (item.viewedBy || []).reduce((inner, entry) => inner + Number(entry.timeSpent || 0), 0);
          return sum + seconds;
        }, 0) / 3600) * 100) / 100,
      },
      assessmentMetrics: {
        attemptCount: assessmentAttempts,
        averageScore: averageAssessmentScore,
        passRate: papers.length > 0
          ? Math.round((papers.filter((item) => Number(item.passRate || 0) > 0).length / papers.length) * 100)
          : 0,
      },
      assignmentMetrics: {
        totalAssignments: assignments.length,
        pendingSubmissions: Math.max(0, assignments.length - progressDocs.reduce((sum, doc) => sum + (doc.submissions || []).length, 0)),
        submissionRate: assignments.length > 0
          ? Math.round((progressDocs.reduce((sum, doc) => sum + (doc.submissions || []).length, 0) / assignments.length) * 100)
          : 0,
      },
      totals: {
        materials: materials.length,
        papers: papers.length,
        assignments: assignments.length,
        planCount: plans.length,
        downloads: totalDownloads,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// ── POST /teacher/:id/hinge-response — students submit hinge answer ───────────
// Body: { studentId, chosen }  (chosen = 0-based option index)
// Tallies responses; when ≥ hingeThreshold % wrong → fires AI re-teach + notifies teacher
router.post('/teacher/:id/hinge-response', authStudent, async (req, res) => {
  try {
    const schoolId  = resolveSchoolId(req);
    const studentId = req.user?.id;
    if (!schoolId || !studentId) return res.status(401).json({ error: 'Unauthorized' });

    const plan = await LessonPlan.findOne({ _id: req.params.id, schoolId }).lean();
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });
    if (!plan.hingeQuestion) return res.status(400).json({ error: 'No hinge question on this lesson plan' });

    const { chosen } = req.body || {};
    const isCorrect = Number(chosen) === Number(plan.hingeAnswer);

    // Track response in additionalNotes (lightweight — no new model needed)
    // Store as JSON in a dedicated field via update
    const HingeResponse = (() => {
      try { return require('../models/HingeResponse'); } catch { return null; }
    })();

    // Use StudentProgress to track the hinge response without a new model
    await StudentProgress.findOneAndUpdate(
      { studentId, schoolId },
      {
        $push: {
          recentActivities: {
            type: 'hinge',
            lessonPlanId: plan._id,
            subject: plan.subject,
            isCorrect,
            at: new Date(),
          },
        },
      },
      { upsert: true, new: true }
    ).catch(() => {});

    // Count responses for this lesson plan from StudentProgress
    const allProgress = await StudentProgress.find({ schoolId }).select('recentActivities').lean();
    const hingeResponses = allProgress.flatMap((p) =>
      (p.recentActivities || []).filter(
        (a) => a.type === 'hinge' && String(a.lessonPlanId) === String(plan._id)
      )
    );

    const total = hingeResponses.length;
    const wrong = hingeResponses.filter((r) => !r.isCorrect).length;
    const wrongPct = total > 0 ? Math.round((wrong / total) * 100) : 0;
    const threshold = plan.hingeThreshold || 50;

    let reteachContent = null;
    if (wrongPct >= threshold && total >= 3) {
      // Generate AI re-teach content
      try {
        const aiResp = await axios.post(`${AI_SERVICE_URL}/generate/teacher`, {
          prompt: `The class struggled with this hinge question: "${plan.hingeQuestion}". ${wrongPct}% answered incorrectly. Generate a concise re-teaching explanation for ${plan.subject} that addresses the common misconception, then provide 2 example problems.`,
          mode: 'lesson_content',
          subject: plan.subject || '',
          context: plan.explanation || '',
        }, { timeout: 45000 });
        reteachContent = aiResp.data?.response || aiResp.data?.content || '';
      } catch (_) {}

      // Notify teacher
      const NotificationService = require('../utils/notificationService');
      await NotificationService.createNotification({
        schoolId,
        title: `⚠️ Re-teach needed: ${plan.title}`,
        message: `${wrongPct}% of students answered the hinge question incorrectly. A re-teach suggestion has been generated.`,
        audience: 'Specific',
        type: 'alert',
        priority: 'high',
        category: 'academic',
        targetUserIds: [plan.teacherId],
        relatedEntity: { entityType: 'lesson_plan', entityId: plan._id },
      }).catch(() => {});
    }

    return res.json({
      success: true,
      data: { isCorrect, wrongPct, total, threshold, reteachContent },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /teacher/:id/exit-quiz-result — aggregate exit quiz score ────────────
// Body: { studentId, score }  (0-100)
// If class avg drops below exitQuizThreshold → AI re-lesson + flag on plan
router.post('/teacher/:id/exit-quiz-result', authStudent, async (req, res) => {
  try {
    const schoolId  = resolveSchoolId(req);
    const studentId = req.user?.id;
    if (!schoolId || !studentId) return res.status(401).json({ error: 'Unauthorized' });

    const plan = await LessonPlan.findOne({ _id: req.params.id, schoolId });
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });

    const { score } = req.body || {};
    const numScore = Math.max(0, Math.min(100, Number(score) || 0));

    // Store exit score in StudentProgress
    await StudentProgress.findOneAndUpdate(
      { studentId, schoolId },
      {
        $push: {
          recentActivities: {
            type: 'exit_quiz',
            lessonPlanId: plan._id,
            subject: plan.subject,
            score: numScore,
            at: new Date(),
          },
        },
      },
      { upsert: true, new: true }
    ).catch(() => {});

    // Compute class average
    const allProgress = await StudentProgress.find({ schoolId }).select('recentActivities').lean();
    const exitScores = allProgress.flatMap((p) =>
      (p.recentActivities || [])
        .filter((a) => a.type === 'exit_quiz' && String(a.lessonPlanId) === String(plan._id))
        .map((a) => a.score)
    );

    const classAvg = exitScores.length
      ? Math.round(exitScores.reduce((s, v) => s + v, 0) / exitScores.length)
      : numScore;

    const threshold = plan.exitQuizThreshold || 60;
    let reteachContent = null;

    if (classAvg < threshold && exitScores.length >= 3 && !plan.exitQuizTriggered) {
      plan.exitQuizTriggered = true;
      await plan.save();

      // AI re-lesson suggestion
      try {
        const aiResp = await axios.post(`${AI_SERVICE_URL}/generate/teacher`, {
          prompt: `The class scored an average of ${classAvg}% on the exit quiz for "${plan.title}" (${plan.subject}). Generate a brief differentiated re-lesson plan focusing on the weakest concepts, with 3 practical activities.`,
          mode: 'lesson_content',
          subject: plan.subject || '',
          context: plan.explanation || '',
        }, { timeout: 45000 });
        reteachContent = aiResp.data?.response || aiResp.data?.content || '';
      } catch (_) {}

      const NotificationService = require('../utils/notificationService');
      await NotificationService.createNotification({
        schoolId,
        title: `📉 Re-teach flag: ${plan.title}`,
        message: `Class exit quiz average is ${classAvg}% (below ${threshold}% threshold). An AI re-lesson suggestion has been generated.`,
        audience: 'Specific',
        type: 'alert',
        priority: 'high',
        category: 'academic',
        targetUserIds: [plan.teacherId],
        relatedEntity: { entityType: 'lesson_plan', entityId: plan._id },
      }).catch(() => {});
    }

    return res.json({ success: true, data: { classAvg, threshold, reteachContent, exitQuizTriggered: plan.exitQuizTriggered } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── GET /teacher/intervention — flagged students for teacher ──────────────────
router.get('/teacher/intervention', authTeacher, async (req, res) => {
  try {
    const schoolId  = resolveSchoolId(req);
    const teacherId = req.user?.id;
    if (!schoolId || !teacherId) return res.status(401).json({ error: 'Unauthorized' });

    const MasteryScore = require('../models/MasteryScore');
    const { MASTERY, ENGAGEMENT } = require('../config/workflowThresholds');
    // Get all subjects this teacher is allocated to
    const allocations = await TeacherAllocation.find({ schoolId, teacherId })
      .select('subject className sections')
      .lean();

    const subjects = [...new Set(allocations.map((a) => a.subject))];

    // Find students stuck below critical threshold with enough attempts
    const flagged = await MasteryScore.find({
      schoolId,
      subject: { $in: subjects },
      score: { $lt: MASTERY.CRITICAL },
      attemptCount: { $gte: ENGAGEMENT.DIFFICULTY_ATTEMPTS },
    })
      .populate('studentId', 'name grade section')
      .sort({ score: 1, attemptCount: -1 })
      .lean();

    // Also flag exit-quiz-triggered lesson plans
    const reteachPlans = await LessonPlan.find({
      schoolId,
      teacherId,
      exitQuizTriggered: true,
    }).select('title subject date exitQuizThreshold').lean();

    return res.json({ success: true, data: { flaggedStudents: flagged, reteachPlans } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ── POST /teacher/:id/grade — update lesson plan fields (curriculum code etc) ─
router.patch('/teacher/:id/meta', authTeacher, async (req, res) => {
  try {
    const schoolId  = resolveSchoolId(req);
    const teacherId = req.user?.id;
    if (!schoolId || !teacherId) return res.status(401).json({ error: 'Unauthorized' });

    const allowed = ['curriculumCode', 'hingeQuestion', 'hingeOptions', 'hingeAnswer', 'hingeThreshold', 'exitQuizThreshold'];
    const update  = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) update[key] = req.body[key];
    }

    const plan = await LessonPlan.findOneAndUpdate(
      { _id: req.params.id, schoolId, teacherId },
      { $set: update },
      { new: true }
    );
    if (!plan) return res.status(404).json({ error: 'Lesson plan not found' });
    return res.json({ success: true, data: plan });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Smart Learning progress is account-backed so a student can resume from
// another device. Local storage remains a fast offline fallback in the UI.
router.get('/student/smart-learning-progress', authStudent, async (req, res) => {
  try {
    const subjectKey = normalizeProgressKey(req.query.subject);
    const topicKey = normalizeProgressKey(req.query.topic);
    if (!subjectKey || !topicKey) return res.status(400).json({ error: 'subject and topic are required' });

    const progress = await SmartLearningProgress.findOne({
      schoolId: req.schoolId,
      studentId: req.userId,
      subjectKey,
      topicKey,
    }).lean();
    return res.json({ success: true, progress: progress || null });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.put('/student/smart-learning-progress', authStudent, async (req, res) => {
  try {
    const subjectKey = normalizeProgressKey(req.body?.subject);
    const topicKey = normalizeProgressKey(req.body?.topic);
    if (!subjectKey || !topicKey) return res.status(400).json({ error: 'subject and topic are required' });

    const completedSteps = Array.isArray(req.body?.completedSteps)
      ? [...new Set(req.body.completedSteps.map((step) => normalizeString(step)).filter(Boolean))]
      : [];
    const progress = await SmartLearningProgress.findOneAndUpdate(
      { schoolId: req.schoolId, studentId: req.userId, subjectKey, topicKey },
      {
        $set: {
          completedSteps,
          topicCompleted: Boolean(req.body?.topicCompleted),
          activeStepId: normalizeString(req.body?.activeStepId),
          scrollTop: Math.max(0, Number(req.body?.scrollTop) || 0),
          lastAccessedAt: new Date(),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    ).lean();
    return res.json({ success: true, progress });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── Tryout Submission (Student) ────────────────────────────────────────────
// POST /api/lesson-plans/student/tryout-submit
router.post('/student/tryout-submit', authStudent, async (req, res) => {
  try {
    const schoolId = req.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const { subjectName, chapterTitle, topicTitle, questions, answers } = req.body;
    if (!Array.isArray(questions) || !Array.isArray(answers)) {
      return res.status(400).json({ error: 'questions and answers arrays are required' });
    }

    const normalizedSubjectName = normalizeString(subjectName);
    const normalizedTopicTitle = normalizeString(topicTitle);

    // Tryouts are practice — every submission is kept as a new attempt.
    const previousAttempts = await TryoutResult.countDocuments({
      studentId: req.userId,
      schoolId,
      subjectName: normalizedSubjectName,
      topicTitle: normalizedTopicTitle,
    });

    const answerDocs = questions.map((q, i) => {
      const studentAnswer = answers[i];
      let isCorrect = null;
      let autoScore = null;

      const qType = String(q.type || '').toLowerCase().replace(/-/g, '_');
      let correctAnswer = null;
      if (qType === 'mcq' && q.correctAnswer !== undefined && q.correctAnswer !== null) {
        isCorrect = Number(studentAnswer?.selectedOption) === Number(q.correctAnswer);
        autoScore = isCorrect ? 1 : 0;
        correctAnswer = Array.isArray(q.options) ? q.options[Number(q.correctAnswer)] : q.correctAnswer;
      } else if (qType === 'choice_matrix' && Array.isArray(q.answers)) {
        const submitted = studentAnswer?.value;
        if (submitted && typeof submitted === 'object') {
          const total = q.answers.length;
          const correctCount = q.answers.reduce((count, expected, idx) => {
            return submitted[String(idx)] === expected ? count + 1 : count;
          }, 0);
          isCorrect = total > 0 && correctCount === total;
          autoScore = total > 0 ? correctCount / total : null;
        }
        correctAnswer = q.statements ? q.statements.map((s, idx) => ({ statement: s, answer: q.answers[idx] })) : q.answers;
      } else if (qType === 'cloze_text' && Array.isArray(q.correctAnswers)) {
        const submitted = studentAnswer?.value;
        if (submitted && typeof submitted === 'object') {
          const total = q.correctAnswers.length;
          const correctCount = q.correctAnswers.reduce((count, expected, idx) => {
            const given = String(submitted[String(idx)] ?? '').trim().toLowerCase();
            const want = String(expected ?? '').trim().toLowerCase();
            return given && given === want ? count + 1 : count;
          }, 0);
          isCorrect = total > 0 && correctCount === total;
          autoScore = total > 0 ? correctCount / total : null;
        }
        correctAnswer = q.correctAnswers;
      } else if (qType === 'cloze_drag_drop' && Array.isArray(q.correctAnswers)) {
        const submitted = studentAnswer?.value;
        if (submitted && typeof submitted === 'object') {
          const total = q.correctAnswers.length;
          const correctCount = q.correctAnswers.reduce((count, expected, idx) => {
            if (expected === undefined || expected === null) return count;
            return Number(submitted[String(idx)]) === Number(expected) ? count + 1 : count;
          }, 0);
          const gradable = q.correctAnswers.filter((a) => a !== undefined && a !== null).length;
          isCorrect = gradable > 0 && correctCount === gradable;
          autoScore = gradable > 0 ? correctCount / gradable : null;
        }
        correctAnswer = q.correctAnswers.map((idx) => (idx !== undefined && idx !== null ? q.options?.[idx] : null));
      } else if (qType === 'cloze_dropdown' && Array.isArray(q.correctAnswers)) {
        const submitted = studentAnswer?.value;
        if (submitted && typeof submitted === 'object') {
          const total = q.correctAnswers.length;
          const correctCount = q.correctAnswers.reduce((count, expected, idx) => {
            if (expected === undefined || expected === null) return count;
            const given = String(submitted[String(idx)] ?? '').trim().toLowerCase();
            const want = String(expected).trim().toLowerCase();
            return given && given === want ? count + 1 : count;
          }, 0);
          const gradable = q.correctAnswers.filter((a) => a !== undefined && a !== null).length;
          isCorrect = gradable > 0 && correctCount === gradable;
          autoScore = gradable > 0 ? correctCount / gradable : null;
        }
        correctAnswer = q.correctAnswers;
      } else if (q.correctAnswer !== undefined && q.correctAnswer !== null) {
        correctAnswer = q.correctAnswer;
      } else if (Array.isArray(q.correctAnswers)) {
        correctAnswer = q.correctAnswers;
      } else if (qType === 'sort_list' && Array.isArray(q.items)) {
        const submitted = studentAnswer?.value;
        if (Array.isArray(submitted)) {
          const total = q.items.length;
          isCorrect = total > 0 && submitted.length === total && submitted.every((idx, pos) => Number(idx) === pos);
          const correctCount = submitted.filter((idx, pos) => Number(idx) === pos).length;
          autoScore = total > 0 ? correctCount / total : null;
        }
        correctAnswer = q.items;
      } else if (qType === 'match_list' && Array.isArray(q.items) && Array.isArray(q.pairs)) {
        const submitted = studentAnswer?.value;
        if (submitted && typeof submitted === 'object') {
          const total = q.items.length;
          const correctCount = q.items.reduce((count, _, idx) => {
            return Number(submitted[String(idx)]) === idx ? count + 1 : count;
          }, 0);
          isCorrect = total > 0 && correctCount === total;
          autoScore = total > 0 ? correctCount / total : null;
        }
        correctAnswer = q.items.map((item, idx) => ({ item, pair: q.pairs[idx] }));
      } else if (qType === 'image_highlighter' && Array.isArray(q.answerRegions) && q.answerRegions.length) {
        // Teacher-drawn correct areas vs student boxes (all in % of the image).
        // A correct area is found when a student box covers its centre or
        // overlaps ≥30% of it. Boxes that touch no correct area count against.
        const submitted = Array.isArray(studentAnswer?.value) ? studentAnswer.value : [];
        const box = (r) => ({ x: Number(r.x) || 0, y: Number(r.y) || 0, w: Math.max(0, Number(r.w) || 0), h: Math.max(0, Number(r.h) || 0) });
        const regions = q.answerRegions.map(box).filter((r) => r.w > 0 && r.h > 0);
        const marks = submitted.map(box).filter((m) => m.w > 0 && m.h > 0);
        const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
        const hits = (m, r) => {
          const cx = r.x + r.w / 2; const cy = r.y + r.h / 2;
          const coversCentre = cx >= m.x && cx <= m.x + m.w && cy >= m.y && cy <= m.y + m.h;
          return coversCentre || overlap(m, r) >= 0.3 * r.w * r.h;
        };
        const found = regions.filter((r) => marks.some((m) => hits(m, r))).length;
        const wrong = marks.filter((m) => !regions.some((r) => hits(m, r) || overlap(m, r) > 0)).length;
        if (regions.length) {
          isCorrect = found === regions.length && wrong === 0;
          autoScore = found / (regions.length + wrong);
        }
        correctAnswer = q.answerRegions.map((r) => ({ x: r.x, y: r.y, w: r.w, h: r.h, label: r.label || '' }));
      }

      return {
        questionId: String(q.id || i),
        questionType: qType,
        questionText: String(q.question || q.text || ''),
        answer: studentAnswer?.value ?? studentAnswer ?? null,
        correctAnswer,
        isCorrect,
        autoScore,
      };
    });

    const autoGradedAnswers = answerDocs.filter((a) => a.autoScore !== null);
    const autoScore = autoGradedAnswers.length > 0
      ? Math.round((autoGradedAnswers.reduce((sum, a) => sum + a.autoScore, 0) / autoGradedAnswers.length) * 100)
      : null;

    const result = await TryoutResult.create({
      studentId: req.userId,
      schoolId,
      subjectName: normalizedSubjectName,
      chapterTitle: normalizeString(chapterTitle),
      topicTitle: normalizedTopicTitle,
      attemptNumber: previousAttempts + 1,
      answers: answerDocs,
      totalQuestions: questions.length,
      autoGradedCount: autoGradedAnswers.length,
      autoScore,
      status: 'submitted',
    });

    return res.status(201).json({ success: true, result: { _id: result._id, attemptNumber: result.attemptNumber, autoScore, autoGradedCount: autoGradedAnswers.length, totalQuestions: questions.length } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/lesson-plans/student/lab-submit — save one run of a Virtual Lab experiment
router.post('/student/lab-submit', authStudent, async (req, res) => {
  try {
    const schoolId = req.schoolId;
    const studentId = req.user?.id || req.userId;
    const body = req.body || {};
    const experimentId = normalizeString(body.experimentId).slice(0, 120);
    if (!experimentId) return res.status(400).json({ error: 'experimentId is required' });
    const clampInt = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
    const quizTotal = clampInt(body.quizTotal, 50);
    const observations = (Array.isArray(body.observations) ? body.observations : [])
      .slice(0, 50)
      .map((o) => ({ day: clampInt(o?.day, 365), text: normalizeString(o?.text).slice(0, 1000) }))
      .filter((o) => o.text);
    const result = await LabResult.create({
      studentId,
      schoolId,
      experimentId,
      title: normalizeString(body.title).slice(0, 200),
      subjectName: normalizeString(body.subjectName).slice(0, 120),
      chapterTitle: normalizeString(body.chapterTitle).slice(0, 200),
      topicTitle: normalizeString(body.topicTitle).slice(0, 200),
      completed: Boolean(body.completed),
      observations,
      quizTotal,
      quizCorrect: Math.min(quizTotal, clampInt(body.quizCorrect, 50)),
      xp: clampInt(body.xp, 300),
    });
    return res.status(201).json({ success: true, result: { _id: result._id, xp: result.xp, createdAt: result.createdAt } });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/lesson-plans/student/lab-results — the student's own lab runs (newest first)
router.get('/student/lab-results', authStudent, async (req, res) => {
  try {
    const results = await LabResult.find({ schoolId: req.schoolId, studentId: req.user?.id || req.userId })
      .select('experimentId title subjectName chapterTitle topicTitle completed quizCorrect quizTotal xp createdAt')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();
    return res.json({ success: true, results });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/lesson-plans/student/tryout-results — student views their own results
router.get('/student/tryout-results', authStudent, async (req, res) => {
  try {
    const schoolId = req.schoolId;
    const { topicTitle } = req.query;
    const filter = { studentId: req.userId, schoolId };
    if (topicTitle) filter.topicTitle = new RegExp(escapeRegex(topicTitle), 'i');

    const results = await TryoutResult.find(filter).sort({ createdAt: -1 }).lean();
    const sanitized = results.map((r) => ({
      ...r,
      answers: (r.answers || []).map(({ correctAnswer, ...rest }) => rest),
    }));
    return res.json({ success: true, results: sanitized });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── Tryout Submissions (Teacher) ───────────────────────────────────────────
// GET /api/lesson-plans/teacher/tryout-submissions
router.get('/teacher/tryout-submissions', authTeacher, async (req, res) => {
  try {
    const schoolId = req.schoolId;
    if (!schoolId) return res.status(400).json({ error: 'schoolId is required' });

    const { topicTitle, subjectName, status } = req.query;
    const filter = { schoolId };
    if (topicTitle) filter.topicTitle = new RegExp(escapeRegex(topicTitle), 'i');
    if (subjectName) filter.subjectName = new RegExp(escapeRegex(subjectName), 'i');
    if (status) filter.status = status;

    const results = await TryoutResult.find(filter)
      .populate('studentId', 'name grade section roll')
      .sort({ createdAt: -1 })
      .lean();

    return res.json({ success: true, results });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// PATCH /api/lesson-plans/teacher/tryout-submissions/:id/grade
router.patch('/teacher/tryout-submissions/:id/grade', authTeacher, async (req, res) => {
  try {
    const schoolId = req.schoolId;
    const { teacherScore, teacherFeedback } = req.body;
    if (teacherScore === undefined) return res.status(400).json({ error: 'teacherScore is required' });

    const result = await TryoutResult.findOneAndUpdate(
      { _id: req.params.id, schoolId },
      { $set: { teacherScore: Number(teacherScore), teacherFeedback: normalizeString(teacherFeedback), status: 'graded' } },
      { new: true }
    );
    if (!result) return res.status(404).json({ error: 'Submission not found' });

    return res.json({ success: true, result });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
// exposed for tests
router.__test = { createPublishedStudentNotification };
