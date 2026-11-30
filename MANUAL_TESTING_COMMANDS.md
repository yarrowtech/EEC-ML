# Manual Testing Commands Guide

This guide shows you all the commands you can use to manually test your application in the terminal.

---

## Current student/parent parity status

The following cross-portal workflows are implemented and covered by focused tests:

- Teacher assignment publication → student visibility → written/PDF submission → teacher grading → published result.
- Student Results shows only teacher-published assignment marks and feedback. For a published exam, verify the card shows the start and end dates for the student's class and section. The summary, score chart, grade, and download should appear to the left of the subject breakdown on wide layouts and above it on narrow layouts.
- For a student with results in two sessions, verify Student Results starts with the active session selected, the dropdown shows both sessions with their class names, and selecting both shows exams from both years. Use Refresh and verify the selected sessions stay selected.
- Student Fees shows student-scoped invoices, receipts, and online payment status.
- Student Health Record and Emotional Wellbeing show persisted school data, with truthful empty states instead of mock records.
- Students can submit and track complaints and view PTMs scheduled for them. PTM confirmation/rescheduling remains parent-only.

Focused verification commands are listed in the assignment and parity checklists below. The production frontend build also completes successfully with `npm run build`.

---

## Teacher marks entry by class and section

1. Sign in as a teacher with different subject allocations in two sections of the same class.
2. In Classes & Work, select a class, section, and subject. Open Exams & Results, then refresh the page. Confirm the header identifies the selected class and section and Marks Entry displays only the selected subject.
3. Return to Classes & Work and choose a different subject in the same class and section. Reopen Exams & Results and confirm Marks Entry follows the new selection.
4. Confirm the Create Exam form and standalone Exams list and search are absent. Scheduled exams should show a locked state, while completed exams without results offer Enter Marks and Bulk Upload. Save marks and verify Edit remains available and Bulk Upload disappears.
5. Open Enter Marks for a completed exam. Verify the roster opens in a modal over Exam Results and shows the student count, roll numbers, names and student codes, marks, grades, status, and remarks. Close it and confirm the exam remains on screen.
6. Enter a score for one student, mark another Absent, and deselect a third. Click Auto Fill and confirm it fills only blank marks for selected students who aren't absent. Save, reopen the roster, and confirm scores, statuses, and remarks persist.
7. Repeat with a teacher whose subject is assigned in the timetable and who also has a separate teacher allocation. Confirm the teacher can open the roster and save marks for the timetabled subject.
8. Verify the exam table sits directly below the Exam Results header and uses the full width. Check that Pass rate is calculated per exam from entered results (for example, 3 passes out of 4 results displays 75%) and shows a dash for an exam without results.
9. Verify the subject appears beside the class and section in the header. In the table, verify the term, date, and maximum marks appear below the exam name and Marked students shows the number of entered results over the roster count (for example, 30/30). On a narrow screen, scroll the table horizontally to reach Actions. As an admin, publish some results and reload the teacher page to check the partial count. Publish the remaining results and verify Result status shows Published. Unpublish all results and verify it shows Unpublished after reload.
10. With network throttling enabled, open Exam Results in a fresh tab and verify the table skeleton is visible until the data loads. Navigate away and back in the same tab within a minute and verify the previous table appears immediately while requests refresh it. Repeating the teacher exam and result overview requests within 15 seconds should return an `X-Cache: HIT` before a write. Save marks or publish results and verify the refreshed table reflects the change.
11. As an admin, publish all entered results for a completed exam. Reload the teacher page and verify Locked replaces Edit. Unpublish one result and verify Edit returns and the published student rows stay locked. Attempt to save a result from a teacher roster that was open before the admin published it and verify the API rejects the change.

## Frontend Testing Commands

### 1. Basic Test Commands

```bash
# Navigate to frontend directory
cd "/media/koushik/New Volume/EEC-NIF/frontend"

# Run all tests once
npm test

# Run tests in watch mode (auto-rerun when files change)
npm run test:watch

# Run tests with coverage report
npm run test:coverage
```

### 2. Run Specific Tests

```bash
# Run a specific test file
npm test LoginForm.test.jsx

# Run tests matching a pattern in the name
npm test -- --testNamePattern="login"

# Run tests in a specific folder
npm test -- __tests__/components

# Run only tests that match a describe block
npm test -- --testNamePattern="Form Validation"
```

### 3. Verbose and Detailed Output

```bash
# Show more details about each test
npm test -- --verbose

# Show test names as they run
npm test -- --verbose --no-coverage

# Run with expanded error messages
npm test -- --expand

# Show all console.log outputs
npm test -- --verbose --silent=false
```

### 4. Watch Mode Options

```bash
# Start watch mode
npm run test:watch

# Once in watch mode, you can press:
# p - Filter by filename pattern
# t - Filter by test name pattern
# a - Run all tests
# f - Run only failed tests
# q - Quit watch mode
# Enter - Trigger a test run
```

### 5. Coverage Reports

```bash
# Generate coverage report
npm run test:coverage

# View coverage report in browser
# After running coverage, open:
# frontend/coverage/lcov-report/index.html
```

### 6. Debugging Tests

```bash
# Run tests with Node inspector (for debugging)
node --inspect-brk node_modules/.bin/jest --runInBand

# Run a single test file with detailed errors
npm test -- LoginForm.test.jsx --verbose --no-coverage
```

---

## Backend Testing Commands

### 1. Basic Test Commands

```bash
# Navigate to backend directory
cd "/media/koushik/New Volume/EEC-NIF/backend"

# Run all tests once
npm test

# Run tests in watch mode
npm run test:watch

# Run tests with coverage
npm run test:coverage
```

### 2. Run Specific Tests

```bash
# Run a specific test file
npm test example.test.js

# Run tests matching a pattern
npm test -- --testNamePattern="user"

# Run tests in a specific folder
npm test -- __tests__/api
```

### 3. Verbose Output

```bash
# Run with verbose output
npm test -- --verbose

# Show all test results
npm test -- --verbose --coverage
```

---

## Practical Examples

### Example 1: Run All Frontend Tests

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"
npm test
```

**Expected Output:**
```
 PASS  src/__tests__/example.test.jsx
 PASS  src/components/__tests__/LoginForm.test.jsx

Test Suites: 2 passed, 2 total
Tests:       20 passed, 20 total
Snapshots:   0 total
Time:        2.036 s
```

### Example 2: Run Only LoginForm Tests

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"
npm test LoginForm
```

**Expected Output:**
```
 PASS  src/components/__tests__/LoginForm.test.jsx
  LoginForm Component
    Rendering
      ✓ renders login form with all essential elements (45 ms)
      ✓ displays welcome message in login mode (12 ms)
    User Interactions
      ✓ allows user to type in username field (89 ms)
      ✓ toggles password visibility when eye icon is clicked (56 ms)
    ... more tests ...

Test Suites: 1 passed, 1 total
Tests:       18 passed, 18 total
```

### Example 3: Run Tests with Coverage

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"
npm run test:coverage
```

**Expected Output:**
```
 PASS  src/components/__tests__/LoginForm.test.jsx
 PASS  src/__tests__/example.test.jsx

--------------------|---------|----------|---------|---------|-------------------
File                | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
--------------------|---------|----------|---------|---------|-------------------
All files           |   78.5  |   65.2   |   82.1  |   79.3  |
 LoginForm.jsx      |   85.2  |   70.5   |   88.9  |   86.1  | 145-152,201-205
--------------------|---------|----------|---------|---------|-------------------

Test Suites: 2 passed, 2 total
Tests:       20 passed, 20 total
```

### Example 4: Watch Mode (Interactive Testing)

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"
npm run test:watch
```

**You'll see an interactive prompt:**
```
Watch Usage
 › Press a to run all tests.
 › Press f to run only failed tests.
 › Press p to filter by a filename regex pattern.
 › Press t to filter by a test name regex pattern.
 › Press q to quit watch mode.
 › Press Enter to trigger a test run.
```

**Try this:**
1. Press `p` and type "Login" to run only LoginForm tests
2. Press `t` and type "validation" to run only validation tests
3. Make changes to your code and watch tests auto-run
4. Press `q` to quit

### Example 5: Run Only Failed Tests

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"

# First run all tests
npm test

# If some fail, run only failed ones
npm test -- --onlyFailures
```

### Example 6: Run Tests for a Specific Feature

```bash
# Run all tests related to "login"
npm test -- --testNamePattern="login"

# Run all tests in LoginForm describe blocks
npm test -- --testNamePattern="LoginForm"

# Run only validation tests
npm test -- --testNamePattern="validation"
```

### Example 7: Run Tests with Detailed Error Output

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"
npm test -- --verbose --expand
```

**This shows:**
- Each test name as it runs
- Full error stack traces
- Expanded object diffs
- All console.log outputs

### Example 8: Check a Single Test File Thoroughly

```bash
cd "/media/koushik/New Volume/EEC-NIF/frontend"
npm test -- LoginForm.test.jsx --verbose --coverage --expand
```

**This gives you:**
- Verbose output showing each test
- Coverage for that specific file
- Expanded error messages
- Detailed test results

---

## Understanding Test Output

### ✅ Passing Test Output
```
 PASS  src/components/__tests__/LoginForm.test.jsx
  LoginForm Component
    Rendering
      ✓ renders login form with all essential elements (45 ms)
```
- Green checkmark ✓ = test passed
- Time in parentheses = how long it took

### ❌ Failing Test Output
```
 FAIL  src/components/__tests__/LoginForm.test.jsx
  LoginForm Component
    Form Validation
      ✕ shows error when submitting with empty username (67 ms)

  ● LoginForm Component › Form Validation › shows error when submitting with empty username

    TestingLibraryElementError: Unable to find an element with the text: /User ID is required/i

      45 |       const submitButton = screen.getByRole('button', { name: /Sign In/i });
      46 |       await user.click(submitButton);
    > 47 |       expect(await screen.findByText(/User ID is required/i)).toBeInTheDocument();
         |                                                                 ^
```
- Red X ✕ = test failed
- Shows which test failed
- Shows the error message
- Shows the line where it failed

### 📊 Coverage Report Output
```
--------------------|---------|----------|---------|---------|-------------------
File                | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s
--------------------|---------|----------|---------|---------|-------------------
All files           |   78.5  |   65.2   |   82.1  |   79.3  |
 LoginForm.jsx      |   85.2  |   70.5   |   88.9  |   86.1  | 145-152,201-205
--------------------|---------|----------|---------|---------|-------------------
```

**What each column means:**
- **% Stmts** = Percentage of statements executed
- **% Branch** = Percentage of if/else branches tested
- **% Funcs** = Percentage of functions called
- **% Lines** = Percentage of lines executed
- **Uncovered Line #s** = Which lines weren't tested

---

## Quick Reference Commands

```bash
# Frontend - Most Used Commands
cd "/media/koushik/New Volume/EEC-NIF/frontend"

npm test                                    # Run all tests
npm test LoginForm                          # Run specific test file
npm run test:watch                          # Watch mode
npm run test:coverage                       # Coverage report
npm test -- --verbose                       # Detailed output
npm test -- --testNamePattern="validation"  # Filter by test name

# Backend - Most Used Commands
cd "/media/koushik/New Volume/EEC-NIF/backend"

npm test                    # Run all tests
npm test example.test.js    # Run specific file
npm run test:watch          # Watch mode
npm run test:coverage       # Coverage report
```

---

## Tips for Manual Testing

### 1. Start with Watch Mode
Watch mode is great for development - it automatically reruns tests when you save files:
```bash
npm run test:watch
```

### 2. Run Specific Tests While Developing
Don't run all tests every time. Focus on what you're working on:
```bash
npm test LoginForm
```

### 3. Check Coverage Regularly
See which parts of your code aren't tested:
```bash
npm run test:coverage
```

### 4. Use Verbose Mode for Debugging
When a test fails and you need more info:
```bash
npm test -- --verbose --expand
```

### 5. Filter Tests by Name
Run only related tests:
```bash
# Only run form validation tests
npm test -- --testNamePattern="validation"

# Only run API-related tests
npm test -- --testNamePattern="API"
```

---

## Troubleshooting

### Tests are running slow?
```bash
# Run tests in parallel (default)
npm test

# Run tests sequentially (slower but easier to debug)
npm test -- --runInBand
```

### Can't see console.log outputs?
```bash
# Show all console outputs
npm test -- --verbose --silent=false
```

### Need to debug a specific test?
```bash
# Add this to your test file temporarily:
test.only('this specific test', () => {
  // your test
});

# Then run:
npm test
```

### Test is flaky (sometimes passes, sometimes fails)?
```bash
# Run the same test multiple times
npm test -- --testNamePattern="flaky test" --runInBand
```

---

## Interactive Testing Session Example

Here's a complete manual testing session:

```bash
# 1. Navigate to frontend
cd "/media/koushik/New Volume/EEC-NIF/frontend"

# 2. Run all tests to see current state
npm test

# 3. Check which test file you want to focus on
npm test -- --listTests

# 4. Run just the LoginForm tests
npm test LoginForm

# 5. Start watch mode to develop
npm run test:watch

# 6. In watch mode, press 'p' and type 'Login'
# Now only LoginForm tests run automatically as you code

# 7. When done, press 'q' to quit watch mode

# 8. Run final coverage check
npm run test:coverage

# 9. View detailed coverage in browser
# Open: frontend/coverage/lcov-report/index.html
```

---

## Multi-tenant Razorpay checklist

1. Set `PAYMENT_ENCRYPTION_KEY` to the output of `openssl rand -base64 32`, restart the backend, and run `cd backend && npm run payments:migrate` before `npm run payments:migrate:apply`.
2. Sign in as a school administrator on the school's tenant domain. Open **Settings → Payment Gateway** and confirm that invalid Test/Live key combinations cannot be saved.
3. Save valid Razorpay test credentials. Reload the page and confirm the Key ID remains visible while both secrets remain blank and cannot be recovered from API responses or logs.
4. Use **Test Connection**, then pay one due invoice from both the student and parent portals. Confirm the checkout Key ID is the school's key, the invoice/receipt updates once, and a retry does not duplicate the payment.
5. Send signed `payment.captured`, `payment.failed`, and `order.paid` test webhooks to `/api/payments/webhook`; repeat each delivery and confirm idempotency. Confirm an invalid signature returns 401.
6. Configure two test organizations with different Razorpay accounts. Confirm each tenant's order uses its own Key ID and that cross-tenant invoice IDs return 403/404.
7. As super admin, open **Organizations → Payment Status**. Confirm provider, enabled state, verification time, transaction totals, and subscription status are visible, but secrets are not.
8. Disconnect the gateway and confirm online checkout is blocked, credentials are removed, and prior receipts/audit records remain.

---

## Teacher assignment workflow checklist

Route checks:

- Manage and create assignments: `/teacher/classes/:classId/assignments/manage`
- Evaluate submissions: `/teacher/classes/:classId/assignments/evaluate`
- The legacy `/teacher/classes/:classId/assignments` route must redirect to the Manage route.

1. Sign in as a teacher and open **Assignments → Manage Assignments**. Confirm the URL ends in `/assignments/manage`, then create an active text assignment for one allocated class, section, subject, and active academic session. Select a published **Lesson Plan** and one of its **Chapters**; confirm plans from other classes, sections, subjects, or teachers are unavailable and that the saved assignment card/details show the chapter tag.
2. Sign in as a student in that class and section. Confirm the assignment appears, submit a written response, and confirm it becomes locked against editing or resubmission.
3. Sign in as a student in another class or section. Confirm the assignment is absent. Attempting to submit directly with the other assignment ID must return `403`.
4. Return as the teacher, open **Evaluate Submissions**, confirm the URL ends in `/assignments/evaluate`, select the submission, and confirm the complete submitted text is visible before marking. Refresh this URL and confirm the evaluation view remains selected. Repeat with a PDF-format assignment and confirm **Open submitted PDF** works.
5. Enter valid marks and feedback. Confirm marks above the assignment total are rejected and that a score of zero can be saved.
6. Before selecting **Publish Result**, return to the student portal and confirm the score and feedback remain hidden and the assignment says it is waiting for teacher review.
7. Select **Publish Result** as the teacher. Confirm the student receives a notification and can now see the score and feedback both on the assignment and under **Academics → Results → Published Assignment Results**.
8. Change a published grade. Confirm it becomes unpublished and must be explicitly published again before the revised result appears to the student.
9. Create a text essay with **Enable AI-assisted essay rubric review** and rubric criteria. Submit it as a student, then confirm the teacher sees the real persisted Ollama suggestion or a pending/failed status—never placeholder feedback or a fabricated confidence score.

Focused automated checks:

```bash
cd backend
npm test -- --runInBand --testPathPatterns=assignmentRoute.test.js

# Preview legacy active assignments missing an academic session; apply only after review.
npm run assignments:migrate-sessions
npm run assignments:migrate-sessions:apply

cd ../frontend
npm test -- --runInBand --runTestsByPath src/teachers/__tests__/AssignmentPortal.test.jsx src/components/__tests__/Assignment.test.jsx src/components/__tests__/ResultsView.test.jsx
```

---

## Student and parent portal parity checklist

1. Sign in as a student and open **Academics → Fees**. Confirm only that student's invoices and recent receipts appear. In Razorpay test mode, pay a partial amount and confirm the paid amount, balance, invoice status, and receipt update exactly once.
2. Open **Wellness → Health Record**. Confirm profile health fields come from the student's real record and that only teacher observations explicitly shared with the family are shown.
3. Open **Wellness → Emotional Wellbeing**. Confirm the latest school assessment appears, or a truthful empty state appears when none has been recorded; no sample/mock history should be displayed.
4. Open **Communication → Complaints**, submit a general complaint, and confirm it is assigned to School Admin. Submit an Academic complaint and confirm it is assigned to the class teacher when one is allocated.
5. Open **Communication → PTM Schedule**. Confirm only meetings for the signed-in student appear. A video meeting may expose its join link, but student controls must not confirm, decline, or reschedule the parent's meeting.
6. Sign in as a different student in the same school and verify they cannot see the first student's health record, wellbeing assessment, complaints, meetings, invoices, assignments, or results.

Focused automated checks:

```bash
cd backend
npm test -- --runInBand __tests__/studentPortalLogger.test.js __tests__/studentMeetingRoute.test.js __tests__/paymentLifecycleService.test.js

cd ../frontend
npm test -- --runInBand src/components/__tests__/StudentFamilyServices.test.jsx src/components/__tests__/StudentFees.test.jsx src/components/__tests__/Dashboard.test.jsx
```

---

## Summary

**Most Important Commands:**
1. `npm test` - Run all tests
2. `npm run test:watch` - Watch mode (auto-rerun)
3. `npm test LoginForm` - Run specific file
4. `npm run test:coverage` - See coverage
5. `npm test -- --verbose` - Detailed output

**Pro Tip:** Start with watch mode (`npm run test:watch`) when developing. It gives you instant feedback as you write code!

## Admin dashboard and student table

- Check dashboard Quick Actions open main menu pages and respect team view permissions.
- Check student table headers and all data are centered on desktop and mobile.
- Clicking a student name or photo should do nothing; the separate View Details button should still open details. Verify selection and other actions still work.

## Student practice paper chapters

Open Practice Papers once, then leave and return within a minute. Verify the subject list appears from the browser cache. Repeat the authenticated practice metadata and Smart Learning map requests directly and check for an `X-Cache: HIT` response.

Open a subject with at least two numbered textbook chapters. Verify Chapter 1 appears before Chapter 2 and each chapter initially displays its topics as separate numbered rows.
Click Whole chapter for a subject with MCQs in two chapters and fill-in-the-blank questions in only one. Verify the test groups both chapters' MCQs together and includes exactly the published fill-in-the-blank questions. Exit and verify the subject's chapter list reappears.
Click Practice whole subject on the right side of the chapter header and verify it opens the same combined test.
Open a lesson tryout from Practice Papers and click Exit practice. Verify the same lesson's tryout cards reappear.
Open a topic with two assigned tryout types. Verify only its assigned types appear, then start one and confirm the Smart Learning Courses test contains only questions of the chosen type.

## Student smart learning attachments

At laptop and desktop widths, open a topic and verify the sticky toolbar aligns with the sidebar and lesson content. Check the Back, text-size, and fullscreen controls while scrolling.

Open a long topic in the lesson reader. Scroll with a mouse wheel and verify the movement eases to a stop. Check that the sidebar and touch scrolling still respond normally, and that enabling reduced motion restores native wheel scrolling.

Open a topic, then return to My Subjects. Confirm “Where you left off” and the bold subject and chapter number appear before the green Continue button, and that the button reopens the same topic.
With a fresh session and no saved topic, confirm Continue opens the first available chapter topic.

Before opening an attachment, check that you can scroll to the last subject on the Smart Learning Courses landing page and to the last chapter on a subject page. Repeat at phone and desktop widths with enough items to overflow.

- Open a topic's Attachments tab at mobile, tablet, and desktop widths. Check that cards fit without horizontal overflow, titles wrap cleanly, and action rows align at the bottom with equal-height buttons.
- Check materials with text only, a file only, and both: Read here stays on one line and opens the reader; Open, individual downloads, and Download all still work.
- Publish a chapter containing PDF, PPTX, JFIF, and worksheet uploads. Verify every file appears once in student Attachments with its filename, file-type icon, and teacher upload category, including when a published material contains multiple attachments.
- Leave Videos & Experiments, Article Reference, Class Notes, and Additional Resources empty. Confirm they produce no attachment cards, generated text and assessments are excluded, and an uploaded worksheet remains visible.
- Publish two plans with the same chapter title and different files, leaving Class Notes empty in the most recently saved plan. Confirm student Attachments shows only that plan's files and worksheet, with no older Cloudinary files or removed category cards. Also remove all files and republish: Attachments must show the empty state.
- Reopen the topic immediately after republishing (within three minutes). Confirm a fresh map request runs and historical files never reappear while the current attachment list is empty or unavailable.
- With one published chapter plan and standalone materials for other chapters in the same subject, open the student subject page. Confirm only the published chapter appears. An explicitly empty chapter list must not turn material topics into chapters; republishing should be reflected on the next visit.
- Publish computer chapters from an unallocated teacher and from a teacher allocated only to science. Neither should appear in the student's computer course. Only the teacher allocated to computer for that student's class/section may contribute computer chapters. A student without subject allocations must receive no chapters.
- For a student assigned through timetable entries only, confirm allocated subjects and the matching teacher's chapters still appear. With multiple classes containing section A, confirm subject lookup uses section A of the student's own class, preferring stored class/section IDs over names.
- Delete a chapter with older duplicate publications: confirm it disappears from student chapters while unrelated chapters remain. Simulate a failed unpublish request: the teacher chapter must remain visible for retry, with no deletion-success message. A previously published chapter edited back to draft must still be unpublished when deleted.
- Open older S3 PDF and JFIF uploads: confirm a browser preview opens without an automatic download. Check the preview response uses inline disposition and the appropriate PDF/image MIME type; the separate download button should still download the file.
- In Study Materials, confirm records from the same subject/chapter combine into one card with the attachment count, uploading teachers, and latest shared date. Expand View materials: each attachment shows a generic file-type label, uploader, date, and working Open link; filenames must not be visible. Search chapters/subjects/teachers and switch subject filters without losing available filter options. Verify the no-materials and no-search-results states.
- On a subject chapter card, confirm the completion checkbox sits beside Start Lesson and the long subtopic introduction and "Click to mark as complete" prompt are hidden. Toggle the checkbox on and off: chapter progress should update and persist after reload without changing other chapters.
## Student study materials by chapter

1. Publish a lesson named Introduction to Computers with an attachment under the textbook chapter Computer Basics.
2. Open `/student/study-materials` as an assigned student and select the subject. Click Computer Basics to reveal its topics, then click Introduction to Computers to show all its attachments. Search for the topic and verify the chapter is found.
3. Open a standalone attachment without lesson-plan metadata and verify it is still available.
4. Verify topics show their chapter and topic numbers, such as `1.1 Introduction to Computers`, and keep the same number after searching. Check that attachments show “Posted by” and that Download saves a stored file while Open previews it.

## Student attendance dashboard

On a portrait tablet, verify the day counts sit beside the attendance chart with the calendar below. On desktop, verify both panels end near their content.

After promoting a student to a new academic session, open Attendance as that student. Confirm prior-session dates are absent from the calendar, totals, and View All history.

Verify the calendar ends at the current month. Open a past month and use Next month to return to the current month.

At desktop and laptop widths, verify Attendance stays within the viewport and the page itself does not scroll. Open View All and scroll the history inside its panel.

Open Attendance on desktop and mobile. Verify Total Attendance appears before the calendar, with the chart centered above the day counts. Switch calendar months and confirm the totals remain the same. Select a marked day and verify it highlights without showing a date summary. Use View All to open the attendance history.

## Student diary navigation

Open My Diary on a tablet in portrait orientation. Verify Back appears before the diary icon and title and returns to the previous page. Open the diary directly in a fresh tab and verify Back opens the student dashboard. Rotate to landscape and verify Back is hidden.

## Student profile cover photo

1. Set a school cover photo and open `/student/profile` as one of its students. Verify the blurred cover fills the banner at desktop and phone widths and that the profile text and photo controls remain readable.
2. Open the profile for a school without a cover and verify the yellow gradient appears.

## Student health records

1. In the teacher portal, save a health check-in for a student through Student Health Records.
2. Sign in as that student and open `/student/health`. Verify the date, teacher, status, health issue, scores, and notes appear when provided. Save an update for the same date and refresh to verify the updated record appears once.
3. Sign in as a different student and verify the record does not appear.

## Student timetable class details

1. Assign a room with a building and floor to a timetable period for the student's class and section.
2. Sign in as the student, open `/student/routine`, and select the subject. Verify that the modal shows the assigned building, floor, room number, and room name if configured. Repeat in the mobile day view.
3. Open a class with only a legacy room number and verify the number still appears, with “To be announced” for the building and floor. Open a break and verify it has no location fields.

## Student exams

Open Student Results on a phone or tablet. Verify each exam appears as a selectable card and assignments appear in a table. Open an exam card to see its scorecard, then use All results to return.
Expand a subject heading in Assignments. Verify its table shows all graded assignments for that subject and collapses when you tap the heading again.
Expand a subject with many assignments. Verify the table scrolls inside the expanded section with its headers visible, and check horizontal scrolling on narrow phones.
Check that Sl No stays on one line and the Results filter displays only class names.

1. Open `/student/exams` on desktop and laptop. Select an exam in the left list and verify its schedule appears on the right. On a tablet, open an exam card and use All exams to return to the list.
2. Switch between All exams, Scheduled, and Completed. Search by subject and filter by term. Verify Clear filters restores the full list.
3. Verify a published exam shows all subjects, including groups with more than five, with dates, times, and venues where available. Check that Download schedule opens the PDF download and Practice test opens the named subject's mock exam.
4. Verify unpublished exams explain when subject dates and rooms will appear. Follow View results and confirm it opens the student Results page.

## Parent results

1. Sign in as a parent and open `/parents/academic`. On desktop, select an exam from the list and verify that its scorecard opens alongside it.
2. On a phone or tablet, open an exam card, then select **All results** to return to the cards. Expand a subject under **Assignments** and verify its marks and teacher feedback.
3. If multiple children are linked, switch children and verify that exam and assignment results belong to the newly selected child.

## Parent dashboard exam dates

Open `/parents` for a child with a published result. Verify **Latest Exam Result** shows the start and end dates configured for that exam group, including when the child's published paper dates cover only part of the schedule.

On a phone or tablet, verify the student card shows the class and section beside the name, with the roll number and assigned class teacher beneath it. Switch children and confirm the details follow the selected child.

In **Quick Actions**, switch between a child with unpaid fees and one whose fees are settled. Verify **Pay Fees** appears only for the child with a balance. Check that pending homework, upcoming exams, and published results show their shortcuts when available.

## Parent bottom navigation

Open the parent portal on a phone and tablet. Verify the five footer tabs are evenly spaced and the active tab shows a violet circle. Open **More** and select **Child Profile**. Verify the panel closes, the profile opens, and **More** stays highlighted. Check that the footer clears the device safe area and the page controls remain visible above it.

In the top bar, tap the profile photo and verify the dropdown contains **Child Profile**, **Documents**, and **Sign out**. For an account without a photo, verify the button shows initials.

## Parent excuse letters

1. Open `/parents/excuse-letters`. Verify the compact summary, table, filters and pagination. On a phone, scroll the table horizontally to reach **View** and open a letter.
2. Select **New Letter** and verify the drawer opens. Choose a child and submit a leave request.
3. For a letter submitted by a child, approve or reject it from **Needs your approval** and verify the letter status updates.

## Parent documents

Open `/parents/documents` for a child with documents. Check that each category, including Medical and Transport, has circular icons and white text on its file count. Confirm only verified Identity documents show the green **Verified** badge.

## Parent child profile

Open `/parents/profile` for a linked child with a saved admission number. Verify **Admission No.** matches the school record.
For a linked child without a saved admission number, verify the profile uses the enrollment number or student code in the same order as admit cards.

## Parent teacher feedback

1. For a linked child with feedback submitted before and during the current feedback window, compare Student Teacher Feedback with `/parents/teacher-feedback`. Verify the same teacher and subject pairs are marked complete.
2. Check a legacy submission stored with just the subject name. Verify it marks the corresponding teacher and subject complete and the parent sees the completion status and submission date.
3. Before a feedback window opens, verify the page fills the content area with **Feedback not started** and hides the teacher list. Once the window opens, verify the list appears and **Given** badges use white text on green. After it closes, verify the list shows completion history alongside the closed status.

## Parent chat

1. Open `/parents/chat` on a laptop and verify the conversation list and active chat appear side by side with independently scrollable content.
2. On a phone or tablet below 1024 px, open a conversation and verify the composer stays above the portal navigation. Use **Back to conversations** to return to the list.
3. Start a conversation from the teacher picker, send a message, and verify that chat settings still apply the selected theme and wallpaper.

## Parent calendar

Open the parent sidebar and verify that School Calendar is absent.

1. Open `/parents/calendar` and navigate to January and December. Verify the month controls stop at the current year's boundaries and Upcoming excludes next year's events.
2. Verify the Upcoming month has white text on red for holidays and on violet for other events. Check that the day has black text on white. Select a row to open its event.

## Parent notices

1. Open `/parents/notices` on a laptop and desktop. Verify the list and detail header omit the poster line and the list omits the target class and section.
2. On a phone or tablet, open a formal notice with a signature and no stored poster name. Verify the list and detail header display the signer's name.
3. On a tablet with multiple pages of notices, rotate between portrait and landscape. Verify **Previous** and **Next** stay visible above the bottom navigation and the notice list scrolls independently.

## Parent fees on phones and tablets

1. Open `/parents/fees` for a child with an unpaid installment. At 390 px, verify the three fee summary cards are compact and the Installment Plan is hidden. Verify **Pay Now** remains visible and the installments still appear in **Transaction History & Dues**.
2. At 768 px and 1024 px, verify the summary cards are compact and installments stay in one horizontal row. With a plan that exceeds the available width, scroll the row to reach the last installment.

## Parent achievements

1. Open `/parents/achievements` on desktop and select an achievement. Verify the certificate opens beside the list. On mobile, tap an achievement to open its certificate fullscreen.
2. Filter by category and class and search by title. Verify achievements from previous sessions appear when their classes are selected.
3. Select **Download** for an uploaded certificate and verify the saved file keeps its type. Download a generated certificate from its preview and fullscreen view and verify it opens as a PNG. Switch children and verify the list and certificate update to the selected child.
4. Visit the page after an award is added to a previously empty gallery. Verify it appears without a hard refresh. In the generated certificate, verify the principal and class teacher names appear above their role labels.

## Student syllabus by academic session

1. Configure the active academic session with start and end dates. For the student's class, section, and assigned teacher, prepare published plans dated before, within, and after that session, plus a draft dated within it.
2. Sign in as the student, open /student/lesson-plan-status, and select the subject. Verify that the overview and chapter list include only published plans dated within the active session, including plans on its first and last days.
3. Switch the active session and select Refresh in Syllabus. Verify that the subject list and progress reflect the newly active session.
4. While viewing a subject, publish another plan for it and select Refresh. Verify that the button is disabled during loading and the new lesson appears in the selected subject.
5. Navigate away and reopen Syllabus within 30 seconds. Verify that the existing lessons render immediately without a new status request. In the browser Network panel, verify that Refresh sends `Cache-Control: no-cache` and the API responds with `X-Cache: MISS`. A normal request for the same student and URL within 30 seconds should return `X-Cache: HIT`.

## Student holidays

1. Open /student/holidays on desktop and mobile. Check that the compact Overview cards sit side by side on desktop and stack without horizontal scrolling on mobile.
2. Move through the calendar months and verify that holiday ranges, published exam dates, and today are highlighted. Open View All for the upcoming list and View Full List for the holiday filters.
3. Download the Holiday List PDF and verify that it contains the school's holidays and date ranges.

## Parent holidays

1. Open `/parents/holidays` and verify that **Overview**, **Holidays**, and **Events** match the student holiday layout. Check the calendar highlights and holiday filters on a phone and desktop.
2. Switch between linked children with different published exams. Verify the calendar and upcoming events show the selected child's exams.
3. Download the Holiday List PDF and verify the school name and holiday date ranges.
