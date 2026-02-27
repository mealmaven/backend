const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');
const { getWeekBounds } = require('../utils/timeHelpers');

// ─── Start Timer ─────────────────────────────────────────────────────────────

async function startTimer(req, res) {
  const { taskId } = req.params;
  const userId = req.user.id;

  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task || !task.isActive) return error(res, 'Task not found', 404);

  const roleName = req.user.role?.name || req.user.roleName;
  const canManage = ['admin', 'manager'].includes(roleName);

  // Only assigned user or manage_tasks can start the timer
  if (task.assignedUserId !== userId && !canManage) {
    return error(res, 'Only the assigned user can start the timer', 403);
  }

  // Check if user already has an active timer anywhere
  const activeLog = await prisma.taskTimeLog.findFirst({
    where: { userId, endedAt: null },
    include: { task: { select: { taskNumber: true, title: true } } },
  });

  if (activeLog) {
    const taskNum = `TASK-${String(activeLog.task.taskNumber).padStart(4, '0')}`;
    return error(res, `You already have an active timer on ${taskNum}. Stop it first.`, 400);
  }

  const startedAt = new Date();

  const log = await prisma.taskTimeLog.create({
    data: { taskId, userId, startedAt },
  });

  // Auto-change status ASSIGNED → WORKING
  if (task.status === 'ASSIGNED') {
    await prisma.task.update({ where: { id: taskId }, data: { status: 'WORKING' } });
    await prisma.taskHistory.create({
      data: {
        taskId,
        changedById: userId,
        fromStatus: 'ASSIGNED',
        toStatus: 'WORKING',
        note: 'Timer started',
      },
    });
  }

  return success(res, log, 201);
}

// ─── Stop Timer ──────────────────────────────────────────────────────────────

async function stopTimer(req, res) {
  const { taskId } = req.params;
  const { logId } = req.body;
  const userId = req.user.id;

  if (!logId) return error(res, 'logId required');

  const log = await prisma.taskTimeLog.findUnique({
    where: { id: logId },
    include: { task: { select: { id: true, title: true, clientId: true } } },
  });

  if (!log) return error(res, 'Time log not found', 404);
  if (log.userId !== userId) return error(res, 'Forbidden', 403);
  if (log.taskId !== taskId) return error(res, 'Log does not belong to this task', 400);
  if (log.endedAt) return error(res, 'Timer already stopped', 400);

  const endedAt = new Date();
  const durationMin = Math.max(1, Math.round((endedAt - new Date(log.startedAt)) / 60000));

  const updatedLog = await prisma.taskTimeLog.update({
    where: { id: logId },
    data: { endedAt, durationMin },
  });

  // Upsert Timesheet for the week of startedAt
  const { weekStart, weekEnd } = getWeekBounds(log.startedAt);

  const timesheet = await prisma.timesheet.upsert({
    where: { userId_weekStart: { userId, weekStart } },
    update: {},
    create: { userId, weekStart, weekEnd, status: 'DRAFT' },
  });

  const entryDate = new Date(log.startedAt);
  entryDate.setUTCHours(0, 0, 0, 0);

  await prisma.timesheetEntry.create({
    data: {
      timesheetId: timesheet.id,
      taskTimeLogId: logId,
      clientId: log.task.clientId || null,
      taskId: log.taskId,
      description: log.task.title,
      durationMin,
      entryDate,
    },
  });

  return success(res, updatedLog);
}

// ─── Get Active Timer ─────────────────────────────────────────────────────────

async function getActiveTimer(req, res) {
  const log = await prisma.taskTimeLog.findFirst({
    where: { userId: req.user.id, endedAt: null },
    include: {
      task: {
        select: {
          id: true,
          taskNumber: true,
          title: true,
          clientId: true,
          client: { select: { businessName: true } },
        },
      },
    },
  });

  return success(res, log || null);
}

// ─── Get Task Logs ────────────────────────────────────────────────────────────

async function getTaskLogs(req, res) {
  const logs = await prisma.taskTimeLog.findMany({
    where: { taskId: req.params.taskId },
    include: {
      user: { select: { id: true, firstName: true, lastName: true } },
    },
    orderBy: { startedAt: 'desc' },
  });

  return success(res, logs);
}

// ─── Force Stop Timer ─────────────────────────────────────────────────────────

async function forceStopTimer(req, res) {
  const { logId } = req.params;

  const log = await prisma.taskTimeLog.findUnique({ where: { id: logId } });
  if (!log) return error(res, 'Time log not found', 404);
  if (log.endedAt) return error(res, 'Timer already stopped', 400);

  const endedAt = new Date();
  const rawDuration = Math.round((endedAt - new Date(log.startedAt)) / 60000);
  const durationMin = Math.min(rawDuration, 480); // cap at 8h

  const updated = await prisma.taskTimeLog.update({
    where: { id: logId },
    data: { endedAt, durationMin },
  });

  return success(res, updated);
}

module.exports = { startTimer, stopTimer, getActiveTimer, getTaskLogs, forceStopTimer };
