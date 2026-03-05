const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');

const TaskStatus = {
  BACKLOG: 'BACKLOG',
  QUEUED: 'QUEUED',
  ASSIGNED: 'ASSIGNED',
  WORKING: 'WORKING',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  CLOSED: 'CLOSED',
};

const TRANSITION_MAP = {
  BACKLOG:          ['QUEUED'],
  QUEUED:           ['ASSIGNED', 'BACKLOG'],
  ASSIGNED:         ['WORKING', 'QUEUED'],
  WORKING:          ['PENDING_APPROVAL', 'QUEUED'],
  PENDING_APPROVAL: ['APPROVED', 'WORKING'],
  APPROVED:         ['CLOSED'],
  CLOSED:           [],
};

// ─── Private Helpers ────────────────────────────────────────────────────────

async function logHistory(taskId, changedById, fields) {
  return prisma.taskHistory.create({
    data: { taskId, changedById, ...fields },
  });
}

async function getScopedWhere(user) {
  const roleName = user.role?.name || user.roleName;

  if (roleName === 'client') {
    const clientUser = await prisma.clientUser.findUnique({ where: { userId: user.id } });
    if (!clientUser) return { id: null }; // return nothing
    return { clientId: clientUser.clientId };
  }

  if (roleName === 'employee') {
    const memberships = await prisma.teamMember.findMany({ where: { userId: user.id } });
    const teamIds = memberships.map((m) => m.teamId);
    return {
      OR: [
        { assignedUserId: user.id },
        { assignedTeamId: { in: teamIds } },
      ],
    };
  }

  if (roleName === 'team_lead') {
    const memberships = await prisma.teamMember.findMany({ where: { userId: user.id, isLead: true } });
    const teamIds = memberships.map((m) => m.teamId);
    return { assignedTeamId: { in: teamIds } };
  }

  // admin / manager — no restriction
  return {};
}

const TASK_INCLUDE = {
  client: { select: { id: true, businessName: true, logoUrl: true } },
  assignedTeam: { select: { id: true, name: true, color: true } },
  assignedUser: { select: { id: true, firstName: true, lastName: true, email: true, avatarUrl: true } },
  createdBy: { select: { id: true, firstName: true, lastName: true, email: true } },
};

// ─── Kanban Board ────────────────────────────────────────────────────────────

async function getKanbanBoard(req, res) {
  const scopedWhere = await getScopedWhere(req.user);

  const tasks = await prisma.task.findMany({
    where: { isActive: true, ...scopedWhere },
    include: TASK_INCLUDE,
    orderBy: { createdAt: 'desc' },
  });

  const grouped = Object.fromEntries(Object.values(TaskStatus).map((s) => [s, []]));
  tasks.forEach((t) => grouped[t.status].push(t));

  return success(res, grouped);
}

// ─── List Tasks ───────────────────────────────────────────────────────────────

async function listTasks(req, res) {
  const { search, status, priority, clientId, assignedTeamId, assignedUserId, page = 1, limit = 20 } = req.query;
  const scopedWhere = await getScopedWhere(req.user);

  const where = { isActive: true, ...scopedWhere };
  if (search) {
    where.OR = [
      { title: { contains: search, mode: 'insensitive' } },
      { description: { contains: search, mode: 'insensitive' } },
    ];
  }
  if (status) where.status = status;
  if (priority) where.priority = priority;
  if (clientId) where.clientId = clientId;
  if (assignedTeamId) where.assignedTeamId = assignedTeamId;
  if (assignedUserId) where.assignedUserId = assignedUserId;

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const [total, tasks] = await Promise.all([
    prisma.task.count({ where }),
    prisma.task.findMany({ where, include: TASK_INCLUDE, orderBy: { createdAt: 'desc' }, skip, take: parseInt(limit) }),
  ]);

  return success(res, { tasks, total, page: parseInt(page), limit: parseInt(limit) });
}

// ─── Get Task ─────────────────────────────────────────────────────────────────

async function getTask(req, res) {
  const roleName = req.user.role?.name || req.user.roleName;
  const isClient = roleName === 'client';

  const task = await prisma.task.findUnique({
    where: { id: req.params.id },
    include: {
      ...TASK_INCLUDE,
      history: {
        include: {
          changedBy: { select: { id: true, firstName: true, lastName: true } },
          fromTeam: { select: { id: true, name: true } },
          toTeam: { select: { id: true, name: true } },
          fromUser: { select: { id: true, firstName: true, lastName: true } },
          toUser: { select: { id: true, firstName: true, lastName: true } },
        },
        orderBy: { createdAt: 'asc' },
      },
      comments: {
        where: isClient ? { isInternal: false } : {},
        include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  if (!task || !task.isActive) return error(res, 'Task not found', 404);

  // Scope check for clients
  if (isClient) {
    const clientUser = await prisma.clientUser.findUnique({ where: { userId: req.user.id } });
    if (!clientUser || clientUser.clientId !== task.clientId) return error(res, 'Forbidden', 403);
  }

  return success(res, task);
}

// ─── Create Task ──────────────────────────────────────────────────────────────

async function createTask(req, res) {
  const roleName = req.user.role?.name || req.user.roleName;
  const { title, description, priority, dueDate, assignedTeamId, assignedUserId } = req.body;
  let { clientId } = req.body;

  if (!title) return error(res, 'Title required');

  // Force clientId for client role
  if (roleName === 'client') {
    const clientUser = await prisma.clientUser.findUnique({ where: { userId: req.user.id } });
    if (!clientUser) return error(res, 'Client profile not found', 400);
    clientId = clientUser.clientId;
  }

  if (!clientId) return error(res, 'clientId required');

  const task = await prisma.task.create({
    data: {
      title,
      description,
      priority: priority || 'MEDIUM',
      status: 'BACKLOG',
      dueDate: dueDate ? new Date(dueDate) : null,
      clientId,
      assignedTeamId: assignedTeamId || null,
      assignedUserId: assignedUserId || null,
      createdById: req.user.id,
    },
    include: TASK_INCLUDE,
  });

  await logHistory(task.id, req.user.id, { toStatus: 'BACKLOG', note: 'Task created' });

  return success(res, task, 201);
}

// ─── Update Task ──────────────────────────────────────────────────────────────

async function updateTask(req, res) {
  const { title, description, priority, dueDate } = req.body;
  const updateData = {};
  if (title !== undefined) updateData.title = title;
  if (description !== undefined) updateData.description = description;
  if (priority !== undefined) updateData.priority = priority;
  if (dueDate !== undefined) updateData.dueDate = dueDate ? new Date(dueDate) : null;

  const task = await prisma.task.update({
    where: { id: req.params.id },
    data: updateData,
    include: TASK_INCLUDE,
  });

  return success(res, task);
}

// ─── Delete Task ──────────────────────────────────────────────────────────────

async function deleteTask(req, res) {
  await prisma.task.update({ where: { id: req.params.id }, data: { isActive: false } });
  return success(res, { message: 'Task deleted' });
}

// ─── Change Task Status ───────────────────────────────────────────────────────

async function changeTaskStatus(req, res) {
  const { status, note } = req.body;
  if (!status) return error(res, 'status required');

  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task || !task.isActive) return error(res, 'Task not found', 404);

  const roleName = req.user.role?.name || req.user.roleName;
  const validNext = TRANSITION_MAP[task.status] || [];
  if (!validNext.includes(status)) {
    return error(res, `Invalid status transition from ${task.status} to ${status}`, 400);
  }

  // Role-based restrictions
  const canManage = ['admin', 'manager'].includes(roleName);
  const canAssign = ['admin', 'manager', 'team_lead'].includes(roleName);

  // QUEUED → ASSIGNED, BACKLOG requires assign_tasks or manage_tasks
  if (['QUEUED'].includes(task.status) && !canAssign && !canManage) {
    return error(res, 'Insufficient permissions for this status transition', 403);
  }

  // ASSIGNED → WORKING requires being the assignee or having assign_tasks
  if (task.status === 'ASSIGNED' && status === 'WORKING') {
    if (task.assignedUserId !== req.user.id && !canAssign) {
      return error(res, 'Only the assigned user or a lead/manager can start work', 403);
    }
  }

  // WORKING → PENDING_APPROVAL: must be assignee or assign_tasks
  if (task.status === 'WORKING' && status === 'PENDING_APPROVAL') {
    if (task.assignedUserId !== req.user.id && !canAssign) {
      return error(res, 'Only the assigned user or a lead/manager can submit for approval', 403);
    }
  }

  // PENDING_APPROVAL → APPROVED: manage_tasks OR owning client
  if (task.status === 'PENDING_APPROVAL' && status === 'APPROVED') {
    if (!canManage) {
      if (roleName === 'client') {
        const clientUser = await prisma.clientUser.findUnique({ where: { userId: req.user.id } });
        if (!clientUser || clientUser.clientId !== task.clientId) {
          return error(res, 'Forbidden', 403);
        }
      } else {
        return error(res, 'Insufficient permissions to approve task', 403);
      }
    }
  }

  // PENDING_APPROVAL → WORKING (reject): manage_tasks only
  if (task.status === 'PENDING_APPROVAL' && status === 'WORKING' && !canManage) {
    return error(res, 'Insufficient permissions to reject task', 403);
  }

  // APPROVED → CLOSED: manage_tasks only
  if (task.status === 'APPROVED' && status === 'CLOSED' && !canManage) {
    return error(res, 'Insufficient permissions to close task', 403);
  }

  const updated = await prisma.task.update({
    where: { id: req.params.id },
    data: { status },
    include: TASK_INCLUDE,
  });

  await logHistory(task.id, req.user.id, { fromStatus: task.status, toStatus: status, note });

  return success(res, updated);
}

// ─── Assign Task ──────────────────────────────────────────────────────────────

async function assignTask(req, res) {
  const { assignedTeamId, assignedUserId, note } = req.body;

  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task || !task.isActive) return error(res, 'Task not found', 404);

  const roleName = req.user.role?.name || req.user.roleName;

  // Team leads can only assign to teams where they are lead
  if (roleName === 'team_lead') {
    if (assignedTeamId) {
      const leadMembership = await prisma.teamMember.findFirst({
        where: { teamId: assignedTeamId, userId: req.user.id, isLead: true },
      });
      if (!leadMembership) return error(res, 'You can only assign to teams where you are a lead', 403);
    }
  }

  // Validate user belongs to team
  if (assignedUserId && assignedTeamId) {
    const membership = await prisma.teamMember.findUnique({
      where: { teamId_userId: { teamId: assignedTeamId, userId: assignedUserId } },
    });
    if (!membership) return error(res, 'User is not a member of the assigned team', 400);
  }

  const newStatus = assignedUserId ? 'ASSIGNED' : assignedTeamId ? 'QUEUED' : task.status;

  const updated = await prisma.task.update({
    where: { id: req.params.id },
    data: {
      assignedTeamId: assignedTeamId || null,
      assignedUserId: assignedUserId || null,
      status: newStatus,
    },
    include: TASK_INCLUDE,
  });

  await logHistory(task.id, req.user.id, {
    fromStatus: task.status,
    toStatus: newStatus,
    fromTeamId: task.assignedTeamId,
    toTeamId: assignedTeamId || null,
    fromUserId: task.assignedUserId,
    toUserId: assignedUserId || null,
    note,
  });

  return success(res, updated);
}

// ─── Transfer Task ────────────────────────────────────────────────────────────

async function transferTask(req, res) {
  const { assignedTeamId, note } = req.body;

  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task || !task.isActive) return error(res, 'Task not found', 404);

  const roleName = req.user.role?.name || req.user.roleName;

  // Employees can only transfer tasks from their own team or assigned to them
  if (roleName === 'employee') {
    const isMember = task.assignedTeamId
      ? await prisma.teamMember.findFirst({
          where: { userId: req.user.id, teamId: task.assignedTeamId },
        })
      : null;
    if (!isMember && task.assignedUserId !== req.user.id) {
      return error(res, 'You can only transfer tasks from your team', 403);
    }
  }

  if (task.assignedTeamId === assignedTeamId) {
    return error(res, 'Task is already assigned to this team', 400);
  }

  const updated = await prisma.task.update({
    where: { id: req.params.id },
    data: { assignedTeamId, assignedUserId: null, status: 'QUEUED' },
    include: TASK_INCLUDE,
  });

  await logHistory(task.id, req.user.id, {
    fromStatus: task.status,
    toStatus: 'QUEUED',
    fromTeamId: task.assignedTeamId,
    toTeamId: assignedTeamId,
    fromUserId: task.assignedUserId,
    toUserId: null,
    note,
  });

  return success(res, updated);
}

// ─── Task History ─────────────────────────────────────────────────────────────

async function getTaskHistory(req, res) {
  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task) return error(res, 'Task not found', 404);

  const history = await prisma.taskHistory.findMany({
    where: { taskId: req.params.id },
    include: {
      changedBy: { select: { id: true, firstName: true, lastName: true } },
      fromTeam: { select: { id: true, name: true } },
      toTeam: { select: { id: true, name: true } },
      fromUser: { select: { id: true, firstName: true, lastName: true } },
      toUser: { select: { id: true, firstName: true, lastName: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  return success(res, history);
}

// ─── Comments ─────────────────────────────────────────────────────────────────

async function listComments(req, res) {
  const roleName = req.user.role?.name || req.user.roleName;
  const isClient = roleName === 'client';

  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task) return error(res, 'Task not found', 404);

  if (isClient) {
    const clientUser = await prisma.clientUser.findUnique({ where: { userId: req.user.id } });
    if (!clientUser || clientUser.clientId !== task.clientId) return error(res, 'Forbidden', 403);
  }

  const comments = await prisma.taskComment.findMany({
    where: {
      taskId: req.params.id,
      ...(isClient ? { isInternal: false } : {}),
    },
    include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
    orderBy: { createdAt: 'asc' },
  });

  return success(res, comments);
}

async function createComment(req, res) {
  const roleName = req.user.role?.name || req.user.roleName;
  const isClient = roleName === 'client';
  const { content, isInternal } = req.body;

  if (!content) return error(res, 'content required');

  const task = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!task || !task.isActive) return error(res, 'Task not found', 404);

  const comment = await prisma.taskComment.create({
    data: {
      taskId: req.params.id,
      userId: req.user.id,
      content,
      isInternal: isClient ? false : Boolean(isInternal),
    },
    include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
  });

  return success(res, comment, 201);
}

async function updateComment(req, res) {
  const { content } = req.body;
  if (!content) return error(res, 'content required');

  const comment = await prisma.taskComment.findUnique({ where: { id: req.params.cid } });
  if (!comment) return error(res, 'Comment not found', 404);
  if (comment.userId !== req.user.id) return error(res, 'Only the author can edit this comment', 403);

  const updated = await prisma.taskComment.update({
    where: { id: req.params.cid },
    data: { content },
    include: { user: { select: { id: true, firstName: true, lastName: true, avatarUrl: true } } },
  });

  return success(res, updated);
}

async function deleteComment(req, res) {
  const roleName = req.user.role?.name || req.user.roleName;
  const canManage = ['admin', 'manager'].includes(roleName);

  const comment = await prisma.taskComment.findUnique({ where: { id: req.params.cid } });
  if (!comment) return error(res, 'Comment not found', 404);

  if (!canManage && comment.userId !== req.user.id) {
    return error(res, 'Insufficient permissions to delete this comment', 403);
  }

  await prisma.taskComment.delete({ where: { id: req.params.cid } });
  return success(res, { message: 'Comment deleted' });
}

module.exports = {
  getKanbanBoard,
  listTasks,
  getTask,
  createTask,
  updateTask,
  deleteTask,
  changeTaskStatus,
  assignTask,
  transferTask,
  getTaskHistory,
  listComments,
  createComment,
  updateComment,
  deleteComment,
};
