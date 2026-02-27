const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');
const { getWeekBounds, getReviewerId, isDeadlinePassed } = require('../utils/timeHelpers');

const ENTRY_INCLUDE = {
  client: { select: { id: true, businessName: true } },
  task: { select: { id: true, taskNumber: true, title: true } },
};

// ─── Get My Timesheet ─────────────────────────────────────────────────────────

async function getMyTimesheet(req, res) {
  const userId = req.user.id;
  let weekStart;

  if (req.query.weekStart) {
    weekStart = new Date(req.query.weekStart);
    weekStart.setUTCHours(0, 0, 0, 0);
  } else {
    weekStart = getWeekBounds(new Date()).weekStart;
  }

  const timesheet = await prisma.timesheet.findUnique({
    where: { userId_weekStart: { userId, weekStart } },
    include: {
      entries: {
        include: ENTRY_INCLUDE,
        orderBy: { entryDate: 'asc' },
      },
      reviewer: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  if (!timesheet) return success(res, null);

  const locked = timesheet.status === 'DRAFT' && isDeadlinePassed(timesheet.weekEnd);
  return success(res, { ...timesheet, isLocked: locked });
}

// ─── Add Manual Entry ─────────────────────────────────────────────────────────

async function addManualEntry(req, res) {
  const userId = req.user.id;
  const { description, durationMin, entryDate, clientId, taskId } = req.body;

  if (!description) return error(res, 'description required');
  if (!durationMin || durationMin < 1) return error(res, 'durationMin must be at least 1');
  if (!entryDate) return error(res, 'entryDate required');

  const date = new Date(entryDate);
  date.setUTCHours(0, 0, 0, 0);

  const { weekStart, weekEnd } = getWeekBounds(date);

  // Verify entryDate is within week
  if (date < weekStart || date > weekEnd) {
    return error(res, 'Entry date must be within the timesheet week', 400);
  }

  const timesheet = await prisma.timesheet.upsert({
    where: { userId_weekStart: { userId, weekStart } },
    update: {},
    create: { userId, weekStart, weekEnd, status: 'DRAFT' },
  });

  // Don't allow adding to submitted/approved/locked timesheets
  if (!['DRAFT', 'REJECTED'].includes(timesheet.status)) {
    return error(res, 'Cannot add entries to a submitted or approved timesheet', 400);
  }

  const entry = await prisma.timesheetEntry.create({
    data: {
      timesheetId: timesheet.id,
      clientId: clientId || null,
      taskId: taskId || null,
      description,
      durationMin: parseInt(durationMin),
      entryDate: date,
    },
    include: ENTRY_INCLUDE,
  });

  return success(res, entry, 201);
}

// ─── Update Entry ─────────────────────────────────────────────────────────────

async function updateEntry(req, res) {
  const userId = req.user.id;
  const { eid } = req.params;
  const { description, durationMin } = req.body;

  const entry = await prisma.timesheetEntry.findUnique({
    where: { id: eid },
    include: { timesheet: true },
  });

  if (!entry) return error(res, 'Entry not found', 404);
  if (entry.timesheet.userId !== userId) return error(res, 'Forbidden', 403);
  if (entry.taskTimeLogId) return error(res, 'Timer-generated entries cannot be edited', 400);
  if (!['DRAFT', 'REJECTED'].includes(entry.timesheet.status)) {
    return error(res, 'Cannot edit entries on a submitted timesheet', 400);
  }

  const updated = await prisma.timesheetEntry.update({
    where: { id: eid },
    data: {
      ...(description !== undefined && { description }),
      ...(durationMin !== undefined && { durationMin: parseInt(durationMin) }),
    },
    include: ENTRY_INCLUDE,
  });

  return success(res, updated);
}

// ─── Delete Entry ─────────────────────────────────────────────────────────────

async function deleteEntry(req, res) {
  const userId = req.user.id;
  const { eid } = req.params;

  const entry = await prisma.timesheetEntry.findUnique({
    where: { id: eid },
    include: { timesheet: true },
  });

  if (!entry) return error(res, 'Entry not found', 404);
  if (entry.timesheet.userId !== userId) return error(res, 'Forbidden', 403);
  if (!['DRAFT', 'REJECTED'].includes(entry.timesheet.status)) {
    return error(res, 'Cannot delete entries on a submitted timesheet', 400);
  }

  await prisma.timesheetEntry.delete({ where: { id: eid } });
  return success(res, { message: 'Entry deleted' });
}

// ─── Submit Timesheet ─────────────────────────────────────────────────────────

async function submitTimesheet(req, res) {
  const userId = req.user.id;
  const { id } = req.params;

  const timesheet = await prisma.timesheet.findUnique({ where: { id } });
  if (!timesheet) return error(res, 'Timesheet not found', 404);
  if (timesheet.userId !== userId) return error(res, 'Forbidden', 403);

  if (!['DRAFT', 'REJECTED'].includes(timesheet.status)) {
    return error(res, 'Only DRAFT or REJECTED timesheets can be submitted', 400);
  }

  if (isDeadlinePassed(timesheet.weekEnd)) {
    await prisma.timesheet.update({ where: { id }, data: { status: 'LOCKED' } });
    return error(res, 'Submission deadline has passed. Timesheet is now locked.', 403);
  }

  const reviewerId = await getReviewerId(userId);

  const updated = await prisma.timesheet.update({
    where: { id },
    data: { status: 'SUBMITTED', submittedAt: new Date(), reviewerId },
  });

  return success(res, updated);
}

// ─── Get Pending Timesheets ───────────────────────────────────────────────────

async function getPendingTimesheets(req, res) {
  const timesheets = await prisma.timesheet.findMany({
    where: { reviewerId: req.user.id, status: 'SUBMITTED' },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, role: { select: { label: true } } } },
      entries: { select: { durationMin: true } },
    },
    orderBy: { submittedAt: 'asc' },
  });

  const result = timesheets.map((ts) => ({
    ...ts,
    totalMin: ts.entries.reduce((s, e) => s + e.durationMin, 0),
  }));

  return success(res, result);
}

// ─── List All Timesheets ──────────────────────────────────────────────────────

async function listAllTimesheets(req, res) {
  const { userId, status, weekStart } = req.query;
  const where = {};

  if (userId) where.userId = userId;
  if (status) where.status = status;
  if (weekStart) {
    const ws = new Date(weekStart);
    ws.setUTCHours(0, 0, 0, 0);
    where.weekStart = ws;
  }

  const timesheets = await prisma.timesheet.findMany({
    where,
    include: {
      user: { select: { id: true, firstName: true, lastName: true, role: { select: { label: true } } } },
      reviewer: { select: { id: true, firstName: true, lastName: true } },
      entries: { select: { durationMin: true } },
    },
    orderBy: [{ weekStart: 'desc' }, { user: { firstName: 'asc' } }],
  });

  const result = timesheets.map((ts) => ({
    ...ts,
    totalMin: ts.entries.reduce((s, e) => s + e.durationMin, 0),
  }));

  return success(res, result);
}

// ─── Get Timesheet By ID ──────────────────────────────────────────────────────

async function getTimesheetById(req, res) {
  const { id } = req.params;
  const userId = req.user.id;
  const roleName = req.user.role?.name || req.user.roleName;
  const canManage = ['admin', 'manager'].includes(roleName);

  const timesheet = await prisma.timesheet.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, firstName: true, lastName: true, role: { select: { label: true } } } },
      reviewer: { select: { id: true, firstName: true, lastName: true } },
      entries: {
        include: ENTRY_INCLUDE,
        orderBy: { entryDate: 'asc' },
      },
    },
  });

  if (!timesheet) return error(res, 'Timesheet not found', 404);
  if (!canManage && timesheet.userId !== userId && timesheet.reviewerId !== userId) {
    return error(res, 'Forbidden', 403);
  }

  return success(res, timesheet);
}

// ─── Approve Timesheet ────────────────────────────────────────────────────────

async function approveTimesheet(req, res) {
  const { id } = req.params;
  const userId = req.user.id;
  const roleName = req.user.role?.name || req.user.roleName;
  const canManage = ['admin', 'manager'].includes(roleName);
  const { reviewNote } = req.body;

  const timesheet = await prisma.timesheet.findUnique({ where: { id } });
  if (!timesheet) return error(res, 'Timesheet not found', 404);

  if (!canManage && timesheet.reviewerId !== userId) {
    return error(res, 'Forbidden', 403);
  }

  if (timesheet.status !== 'SUBMITTED') {
    return error(res, 'Only SUBMITTED timesheets can be approved', 400);
  }

  const updated = await prisma.timesheet.update({
    where: { id },
    data: { status: 'APPROVED', reviewedAt: new Date(), reviewNote: reviewNote || null },
  });

  return success(res, updated);
}

// ─── Reject Timesheet ─────────────────────────────────────────────────────────

async function rejectTimesheet(req, res) {
  const { id } = req.params;
  const userId = req.user.id;
  const roleName = req.user.role?.name || req.user.roleName;
  const canManage = ['admin', 'manager'].includes(roleName);
  const { note } = req.body;

  if (!note) return error(res, 'A rejection note is required', 400);

  const timesheet = await prisma.timesheet.findUnique({ where: { id } });
  if (!timesheet) return error(res, 'Timesheet not found', 404);

  if (!canManage && timesheet.reviewerId !== userId) {
    return error(res, 'Forbidden', 403);
  }

  if (timesheet.status !== 'SUBMITTED') {
    return error(res, 'Only SUBMITTED timesheets can be rejected', 400);
  }

  const updated = await prisma.timesheet.update({
    where: { id },
    data: { status: 'REJECTED', reviewedAt: new Date(), reviewNote: note },
  });

  return success(res, updated);
}

// ─── Unlock Timesheet ─────────────────────────────────────────────────────────

async function unlockTimesheet(req, res) {
  const { id } = req.params;

  const timesheet = await prisma.timesheet.findUnique({ where: { id } });
  if (!timesheet) return error(res, 'Timesheet not found', 404);

  const updated = await prisma.timesheet.update({
    where: { id },
    data: { status: 'DRAFT' },
  });

  return success(res, updated);
}

module.exports = {
  getMyTimesheet,
  addManualEntry,
  updateEntry,
  deleteEntry,
  submitTimesheet,
  getPendingTimesheets,
  listAllTimesheets,
  getTimesheetById,
  approveTimesheet,
  rejectTimesheet,
  unlockTimesheet,
};
