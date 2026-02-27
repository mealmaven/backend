const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');

async function listRoles(req, res) {
  const roles = await prisma.role.findMany({
    include: {
      rolePermissions: {
        include: { permission: true },
      },
    },
    orderBy: { name: 'asc' },
  });
  return success(res, roles);
}

async function getAllPermissions(req, res) {
  const permissions = await prisma.permission.findMany({ orderBy: { group: 'asc' } });
  return success(res, permissions);
}

async function getRolePermissions(req, res) {
  const role = await prisma.role.findUnique({
    where: { id: req.params.id },
    include: {
      rolePermissions: {
        include: { permission: true },
      },
    },
  });
  if (!role) return error(res, 'Role not found', 404);
  return success(res, role);
}

async function updateRolePermissions(req, res) {
  const { permissions } = req.body; // array of { permissionId, granted }
  if (!Array.isArray(permissions)) return error(res, 'permissions must be an array');

  const role = await prisma.role.findUnique({ where: { id: req.params.id } });
  if (!role) return error(res, 'Role not found', 404);

  for (const { permissionId, granted } of permissions) {
    await prisma.rolePermission.upsert({
      where: { roleId_permissionId: { roleId: req.params.id, permissionId } },
      update: { granted },
      create: { roleId: req.params.id, permissionId, granted },
    });
  }

  const updated = await prisma.role.findUnique({
    where: { id: req.params.id },
    include: { rolePermissions: { include: { permission: true } } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'UPDATE_PERMISSIONS', entity: 'Role', entityId: req.params.id },
  });

  return success(res, updated);
}

module.exports = { listRoles, getAllPermissions, getRolePermissions, updateRolePermissions };
