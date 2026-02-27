const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');

async function listTeams(req, res) {
  const teams = await prisma.team.findMany({
    where: { isActive: true },
    include: {
      members: {
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      },
    },
    orderBy: { name: 'asc' },
  });
  return success(res, teams);
}

async function getTeam(req, res) {
  const team = await prisma.team.findUnique({
    where: { id: req.params.id },
    include: {
      members: {
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
        },
      },
    },
  });
  if (!team) return error(res, 'Team not found', 404);
  return success(res, team);
}

async function createTeam(req, res) {
  const { name, description, color } = req.body;
  if (!name) return error(res, 'Team name required');

  const existing = await prisma.team.findUnique({ where: { name } });
  if (existing) return error(res, 'A team with this name already exists', 400);

  const team = await prisma.team.create({ data: { name, description, color } });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'CREATE', entity: 'Team', entityId: team.id },
  });

  return success(res, team, 201);
}

async function updateTeam(req, res) {
  const { name, description, color, isActive } = req.body;
  const updateData = {};
  if (name !== undefined) updateData.name = name;
  if (description !== undefined) updateData.description = description;
  if (color !== undefined) updateData.color = color;
  if (isActive !== undefined) updateData.isActive = isActive === 'true' || isActive === true;

  const team = await prisma.team.update({ where: { id: req.params.id }, data: updateData });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'UPDATE', entity: 'Team', entityId: team.id },
  });

  return success(res, team);
}

async function deleteTeam(req, res) {
  await prisma.team.update({ where: { id: req.params.id }, data: { isActive: false } });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'DELETE', entity: 'Team', entityId: req.params.id },
  });

  return success(res, { message: 'Team deactivated' });
}

async function addTeamMember(req, res) {
  const { userId, isLead } = req.body;
  if (!userId) return error(res, 'userId required');

  const existing = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: req.params.id, userId } },
  });
  if (existing) return error(res, 'User is already a member of this team', 400);

  const member = await prisma.teamMember.create({
    data: { teamId: req.params.id, userId, isLead: isLead || false },
    include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'CREATE', entity: 'TeamMember', entityId: member.id },
  });

  return success(res, member, 201);
}

async function updateTeamMember(req, res) {
  const { isLead } = req.body;
  const member = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: req.params.id, userId: req.params.userId } },
  });
  if (!member) return error(res, 'Team member not found', 404);

  const updated = await prisma.teamMember.update({
    where: { teamId_userId: { teamId: req.params.id, userId: req.params.userId } },
    data: { isLead: isLead === true || isLead === 'true' },
    include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'UPDATE', entity: 'TeamMember', entityId: member.id },
  });

  return success(res, updated);
}

async function removeTeamMember(req, res) {
  const member = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId: req.params.id, userId: req.params.userId } },
  });
  if (!member) return error(res, 'Team member not found', 404);

  await prisma.teamMember.delete({
    where: { teamId_userId: { teamId: req.params.id, userId: req.params.userId } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'DELETE', entity: 'TeamMember', entityId: member.id },
  });

  return success(res, { message: 'Member removed from team' });
}

async function getMyTeams(req, res) {
  const memberships = await prisma.teamMember.findMany({
    where: { userId: req.user.id },
    include: {
      team: {
        include: {
          members: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
        },
      },
    },
  });
  const teams = memberships.map((m) => ({ ...m.team, isLead: m.isLead }));
  return success(res, teams);
}

module.exports = {
  listTeams, getTeam, createTeam, updateTeam, deleteTeam,
  addTeamMember, updateTeamMember, removeTeamMember, getMyTeams,
};
