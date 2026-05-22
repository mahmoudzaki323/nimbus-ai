/**
 * Seed script for Nimbus database
 * Creates sample data for development and testing
 *
 * Run with: npx prisma db seed
 */

import { PrismaClient } from '../src/generated/prisma'

const prisma = new PrismaClient()

async function main() {
  console.log('🌱 Seeding database...')

  // Clean up existing data (in reverse order of dependencies)
  await prisma.question.deleteMany()
  await prisma.sequenceStep.deleteMany()
  await prisma.sequence.deleteMany()
  await prisma.capture.deleteMany()
  await prisma.task.deleteMany()
  await prisma.user.deleteMany()

  console.log('  Cleared existing data')

  // Create demo user
  const user = await prisma.user.create({
    data: {
      email: 'demo@nimbusai.cloud',
      settings: {
        capture_enabled: true,
        question_mode: 'curious',
        blocked_apps: ['com.1password.1password', 'com.apple.keychainaccess'],
        blocked_urls: ['*.bank.com/*', '*.chase.com/*'],
        sensitive_detection: true,
        retention_days: 90,
      },
      subscription: {
        plan: 'free',
        status: 'active',
        storage_used_gb: 0.5,
        storage_limit_gb: 5,
        api_calls_used: 50,
        api_calls_limit: 100,
      },
    },
  })

  console.log(`  Created user: ${user.email}`)

  // Create sample tasks
  const navigateCanvasTask = await prisma.task.create({
    data: {
      userId: user.id,
      name: 'Navigate to Canvas',
      description: 'Open Canvas LMS and navigate to course page',
      intent: 'Access Canvas learning management system to view courses',
      isReusablePattern: true,
      confidence: 0.95,
      userVerified: true,
      appContexts: ['com.apple.Safari', 'com.google.Chrome'],
      urlPatterns: ['*.instructure.com/*', 'canvas.*.edu/*'],
      firstOccurrence: new Date('2026-01-15T10:00:00Z'),
      lastOccurrence: new Date('2026-02-01T14:30:00Z'),
      occurrenceCount: 15,
    },
  })

  const submitHomeworkTask = await prisma.task.create({
    data: {
      userId: user.id,
      name: 'Submit CS101 Homework',
      description: 'Complete workflow for submitting assignments on Canvas',
      intent: 'Submit a completed assignment to Canvas LMS for grading',
      confidence: 0.88,
      userVerified: true,
      appContexts: ['com.apple.Safari'],
      urlPatterns: ['canvas.university.edu/courses/*/assignments/*'],
      prerequisites: ['Assignment file is ready', 'Canvas account is logged in'],
      outcomes: ['Assignment submitted successfully', 'Confirmation message shown'],
      firstOccurrence: new Date('2026-01-20T14:00:00Z'),
      lastOccurrence: new Date('2026-01-28T16:45:00Z'),
      occurrenceCount: 3,
    },
  })

  console.log(`  Created 2 tasks`)

  // Create a sequence for the submit homework task
  const sequence = await prisma.sequence.create({
    data: {
      taskId: submitHomeworkTask.id,
      userId: user.id,
      startedAt: new Date('2026-01-28T16:30:00Z'),
      endedAt: new Date('2026-01-28T16:45:00Z'),
      stepCount: 4,
    },
  })

  console.log(`  Created sequence with ${sequence.stepCount} steps`)

  // Create sample captures for the sequence
  const now = Date.now()
  const captures = await Promise.all([
    prisma.capture.create({
      data: {
        userId: user.id,
        timestamp: BigInt(now - 900000), // 15 min ago
        screenshotUrl: 'https://s3.amazonaws.com/nimbus-screenshots/demo/step1.png',
        screenshotHash: 'a1b2c3d4e5f6',
        activeApp: { bundle_id: 'com.apple.Safari', name: 'Safari', window_title: 'Canvas LMS' },
        activeUrl: 'https://canvas.university.edu',
        triggerType: 'click',
        mousePosition: { x: 500, y: 300 },
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        ocrText: 'Canvas Dashboard CS101 Introduction to Computer Science',
        screenState: 'list',
        sequenceId: sequence.id,
        taskId: submitHomeworkTask.id,
        positionInSequence: 1,
      },
    }),
    prisma.capture.create({
      data: {
        userId: user.id,
        timestamp: BigInt(now - 600000), // 10 min ago
        screenshotUrl: 'https://s3.amazonaws.com/nimbus-screenshots/demo/step2.png',
        screenshotHash: 'b2c3d4e5f6g7',
        activeApp: { bundle_id: 'com.apple.Safari', name: 'Safari', window_title: 'CS101 - Assignments' },
        activeUrl: 'https://canvas.university.edu/courses/12345/assignments',
        triggerType: 'click',
        mousePosition: { x: 400, y: 250 },
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        ocrText: 'Assignments Week 4 Homework Due Feb 1',
        uiElements: [
          { type: 'button', text: 'Submit Assignment', position: { x: 800, y: 400 } },
          { type: 'link', text: 'Week 4 Homework', position: { x: 400, y: 250 } },
        ],
        screenState: 'list',
        sequenceId: sequence.id,
        taskId: submitHomeworkTask.id,
        positionInSequence: 2,
      },
    }),
    prisma.capture.create({
      data: {
        userId: user.id,
        timestamp: BigInt(now - 300000), // 5 min ago
        screenshotUrl: 'https://s3.amazonaws.com/nimbus-screenshots/demo/step3.png',
        screenshotHash: 'c3d4e5f6g7h8',
        activeApp: { bundle_id: 'com.apple.Safari', name: 'Safari', window_title: 'Submit: Week 4 Homework' },
        activeUrl: 'https://canvas.university.edu/courses/12345/assignments/678/submissions/new',
        triggerType: 'click',
        mousePosition: { x: 600, y: 400 },
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        ocrText: 'Submit Assignment Choose File homework.pdf Submit',
        uiElements: [
          { type: 'button', text: 'Choose File', position: { x: 400, y: 350 } },
          { type: 'button', text: 'Submit Assignment', position: { x: 600, y: 450 } },
        ],
        screenState: 'form',
        sequenceId: sequence.id,
        taskId: submitHomeworkTask.id,
        positionInSequence: 3,
      },
    }),
    prisma.capture.create({
      data: {
        userId: user.id,
        timestamp: BigInt(now - 60000), // 1 min ago
        screenshotUrl: 'https://s3.amazonaws.com/nimbus-screenshots/demo/step4.png',
        screenshotHash: 'd4e5f6g7h8i9',
        activeApp: { bundle_id: 'com.apple.Safari', name: 'Safari', window_title: 'Submission Successful' },
        activeUrl: 'https://canvas.university.edu/courses/12345/assignments/678/submissions/999',
        triggerType: 'click',
        mousePosition: { x: 600, y: 450 },
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        ocrText: 'Your submission has been received! homework.pdf Submitted at 4:45 PM',
        screenState: 'confirmation',
        sequenceId: sequence.id,
        taskId: submitHomeworkTask.id,
        positionInSequence: 4,
      },
    }),
  ])

  console.log(`  Created ${captures.length} captures`)

  // Create sequence steps
  const steps = await Promise.all([
    prisma.sequenceStep.create({
      data: {
        sequenceId: sequence.id,
        captureId: captures[0].id,
        position: 1,
        action: { type: 'navigate', target: 'Canvas website', value: 'https://canvas.university.edu' },
        intent: 'Open Canvas to access course assignments',
        expectedBefore: 'Browser open on any page',
        expectedAfter: 'Canvas login page or dashboard',
        alternativeTargets: ['Canvas bookmark', 'Search for Canvas'],
      },
    }),
    prisma.sequenceStep.create({
      data: {
        sequenceId: sequence.id,
        captureId: captures[1].id,
        position: 2,
        action: { type: 'click', target: 'CS101 course tile' },
        intent: 'Navigate to the specific course',
        reasoning: 'User clicked CS101 because that is where the homework is due',
        expectedBefore: 'Canvas dashboard with course tiles visible',
        expectedAfter: 'Course page with assignments visible',
        alternativeTargets: ['Search for course', 'Use left sidebar navigation'],
      },
    }),
    prisma.sequenceStep.create({
      data: {
        sequenceId: sequence.id,
        captureId: captures[2].id,
        position: 3,
        action: { type: 'click', target: 'Week 4 Homework assignment link' },
        intent: 'Open the specific assignment to submit',
        expectedBefore: 'Assignment list page',
        expectedAfter: 'Assignment submission form',
      },
    }),
    prisma.sequenceStep.create({
      data: {
        sequenceId: sequence.id,
        captureId: captures[3].id,
        position: 4,
        action: { type: 'click', target: 'Submit Assignment button' },
        intent: 'Finalize and submit the assignment',
        reasoning: 'File was already attached, clicked submit to complete',
        expectedBefore: 'Submission form with file attached',
        expectedAfter: 'Confirmation message showing successful submission',
        skipConditions: ['If assignment already submitted'],
      },
    }),
  ])

  console.log(`  Created ${steps.length} sequence steps`)

  // Create sample questions
  const questions = await Promise.all([
    prisma.question.create({
      data: {
        userId: user.id,
        captureId: captures[1].id,
        questionType: 'intent',
        questionText: 'What were you trying to accomplish when you clicked on CS101?',
        suggestedAnswers: [
          'Submit an assignment',
          'Check grades',
          'View lecture materials',
          'Participate in discussion',
        ],
        status: 'answered',
        answer: 'Submit an assignment',
        answeredAt: new Date('2026-01-28T17:00:00Z'),
        expiresAt: new Date('2026-01-29T16:30:00Z'),
      },
    }),
    prisma.question.create({
      data: {
        userId: user.id,
        captureId: null,
        questionType: 'task_id',
        questionText: 'What task does this activity belong to?',
        suggestedAnswers: ['Submit homework', 'Check grades', 'View syllabus', 'New task'],
        status: 'pending',
        expiresAt: new Date('2026-02-03T12:00:00Z'),
      },
    }),
  ])

  console.log(`  Created ${questions.length} questions`)

  // Create additional standalone captures (not part of sequence)
  const standaloneCaptures = await Promise.all([
    prisma.capture.create({
      data: {
        userId: user.id,
        timestamp: BigInt(now - 3600000), // 1 hour ago
        screenshotUrl: 'https://s3.amazonaws.com/nimbus-screenshots/demo/standalone1.png',
        screenshotHash: 'e5f6g7h8i9j0',
        activeApp: { bundle_id: 'com.apple.mail', name: 'Mail', window_title: 'Inbox' },
        triggerType: 'app_switch',
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        ocrText: 'Inbox 5 new messages Professor Smith Re: Office Hours',
        screenState: 'list',
      },
    }),
    prisma.capture.create({
      data: {
        userId: user.id,
        timestamp: BigInt(now - 7200000), // 2 hours ago
        screenshotUrl: 'https://s3.amazonaws.com/nimbus-screenshots/demo/standalone2.png',
        screenshotHash: 'f6g7h8i9j0k1',
        activeApp: { bundle_id: 'com.microsoft.VSCode', name: 'Visual Studio Code', window_title: 'homework.py' },
        triggerType: 'keypress',
        keyboardModifiers: ['Cmd', 'S'],
        screenDimensions: { width: 1920, height: 1080, scale: 2 },
        ocrText: 'def solve_problem(): return solution',
        screenState: 'form',
      },
    }),
  ])

  console.log(`  Created ${standaloneCaptures.length} standalone captures`)

  console.log('\n✅ Database seeded successfully!')
  console.log(`
Summary:
  - 1 user (demo@nimbusai.cloud)
  - 3 tasks (with hierarchy)
  - 1 sequence with 4 steps
  - ${captures.length + standaloneCaptures.length} captures total
  - ${questions.length} questions
  `)
}

main()
  .catch((e) => {
    console.error('❌ Seed failed:', e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
