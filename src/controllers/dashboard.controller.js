const prisma = require('../config/db');
const { success } = require('../utils/apiResponse');
const { getWeekBounds } = require('../utils/timeHelpers');

const STATUS_LABELS = {
  BACKLOG: 'Backlog',
  QUEUED: 'Queued',
  ASSIGNED: 'Assigned',
  WORKING: 'In Progress',
  PENDING_APPROVAL: 'Pending Approval',
  APPROVED: 'Approved',
  CLOSED: 'Closed',
};

const PRIORITY_LABELS = {
  LOW: 'Low',
  MEDIUM: 'Medium',
  HIGH: 'High',
  URGENT: 'Urgent',
};

async function getDashboardStats(req, res) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const { weekStart, weekEnd } = getWeekBounds(new Date());

  const [
    totalClients,
    activeClients,
    totalServices,
    totalUsers,
    activeAssignments,
    totalActiveTasks,
    workingTasks,
    pendingApprovalTasks,
    overdueTasks,
    allActiveTasks,
    allEntries,
    timesheetUsers,
    submittedTimesheets,
    recentLogs,
    teamHoursRaw,
  ] = await Promise.all([
    prisma.client.count(),
    prisma.client.count({ where: { isActive: true } }),
    prisma.service.count({ where: { isActive: true } }),
    prisma.user.count({ where: { isActive: true, role: { name: { not: 'client' } } } }),
    prisma.clientService.count({ where: { status: 'ACTIVE' } }),
    prisma.task.count({ where: { isActive: true, status: { not: 'CLOSED' } } }),
    prisma.task.count({ where: { isActive: true, status: 'WORKING' } }),
    prisma.task.count({ where: { isActive: true, status: 'PENDING_APPROVAL' } }),
    prisma.task.count({
      where: {
        isActive: true,
        dueDate: { lt: today },
        status: { notIn: ['APPROVED', 'CLOSED'] },
      },
    }),
    prisma.task.findMany({
      where: { isActive: true },
      select: { status: true, priority: true },
    }),
    prisma.timesheetEntry.findMany({
      where: {
        entryDate: { gte: weekStart, lte: weekEnd },
        clientId: { not: null },
      },
      include: { client: { select: { id: true, businessName: true } } },
    }),
    prisma.user.count({
      where: { isActive: true, role: { name: { in: ['employee', 'team_lead', 'manager'] } } },
    }),
    prisma.timesheet.count({
      where: { weekStart, status: { in: ['SUBMITTED', 'APPROVED'] } },
    }),
    prisma.auditLog.findMany({
      take: 10,
      orderBy: { createdAt: 'desc' },
      include: { user: { select: { firstName: true, lastName: true } } },
    }),
    // Hours by team via task assignments this week
    prisma.timesheetEntry.findMany({
      where: { entryDate: { gte: weekStart, lte: weekEnd } },
      include: {
        task: {
          select: {
            assignedTeamId: true,
            assignedTeam: { select: { id: true, name: true } },
          },
        },
      },
    }),
  ]);

  // Group allActiveTasks by status
  const statusCounts = {};
  const priorityCounts = {};
  for (const t of allActiveTasks) {
    statusCounts[t.status] = (statusCounts[t.status] || 0) + 1;
    priorityCounts[t.priority] = (priorityCounts[t.priority] || 0) + 1;
  }

  const tasksByStatus = Object.entries(STATUS_LABELS).map(([status, label]) => ({
    status,
    label,
    count: statusCounts[status] || 0,
  }));

  const tasksByPriority = Object.entries(PRIORITY_LABELS).map(([priority, label]) => ({
    priority,
    label,
    count: priorityCounts[priority] || 0,
  }));

  // Hours by client
  const clientMap = {};
  for (const entry of allEntries) {
    const cid = entry.clientId;
    if (!clientMap[cid]) {
      clientMap[cid] = { clientId: cid, clientName: entry.client?.businessName || '—', totalMinutes: 0 };
    }
    clientMap[cid].totalMinutes += entry.durationMin;
  }
  const hoursByClient = Object.values(clientMap).sort((a, b) => b.totalMinutes - a.totalMinutes);

  // Hours by team
  const teamMap = {};
  for (const entry of teamHoursRaw) {
    const team = entry.task?.assignedTeam;
    if (!team) continue;
    if (!teamMap[team.id]) {
      teamMap[team.id] = { teamId: team.id, teamName: team.name, totalMinutes: 0 };
    }
    teamMap[team.id].totalMinutes += entry.durationMin;
  }
  const hoursByTeam = Object.values(teamMap).sort((a, b) => b.totalMinutes - a.totalMinutes);

  const complianceRate = timesheetUsers > 0 ? Math.round((submittedTimesheets / timesheetUsers) * 100) : 0;

  return success(res, {
    totalClients,
    activeClients,
    totalServices,
    totalUsers,
    activeAssignments,
    taskStats: {
      totalActive: totalActiveTasks,
      working: workingTasks,
      pendingApproval: pendingApprovalTasks,
      overdue: overdueTasks,
    },
    tasksByStatus,
    tasksByPriority,
    timesheetCompliance: {
      weekStart: weekStart.toISOString().split('T')[0],
      totalUsers: timesheetUsers,
      submitted: submittedTimesheets,
      rate: complianceRate,
    },
    hoursByClient,
    hoursByTeam,
    recentLogs,
  });
}

module.exports = { getDashboardStats };
