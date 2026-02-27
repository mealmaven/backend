const prisma = require('../config/db');
const { hashPassword } = require('../utils/password');
const { success, error } = require('../utils/apiResponse');

async function listUsers(req, res) {
  const users = await prisma.user.findMany({
    include: { role: { select: { id: true, name: true, label: true } } },
    orderBy: { createdAt: 'desc' },
  });
  return success(res, users.map(sanitize));
}

async function getUser(req, res) {
  const user = await prisma.user.findUnique({
    where: { id: req.params.id },
    include: { role: { select: { id: true, name: true, label: true } } },
  });
  if (!user) return error(res, 'User not found', 404);
  return success(res, sanitize(user));
}

async function createUser(req, res) {
  const { firstName, lastName, email, password, phone, roleId } = req.body;
  if (!firstName || !lastName || !email || !password || !roleId) {
    return error(res, 'Required fields missing');
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return error(res, 'Email already in use');

  const passwordHash = await hashPassword(password);
  const user = await prisma.user.create({
    data: { firstName, lastName, email, passwordHash, phone, roleId },
    include: { role: { select: { id: true, name: true, label: true } } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'CREATE', entity: 'User', entityId: user.id },
  });

  return success(res, sanitize(user), 201);
}

async function updateUser(req, res) {
  const { firstName, lastName, email, phone, roleId, password } = req.body;
  const updateData = {};
  if (firstName !== undefined) updateData.firstName = firstName;
  if (lastName !== undefined) updateData.lastName = lastName;
  if (email !== undefined) updateData.email = email;
  if (phone !== undefined) updateData.phone = phone;
  if (roleId !== undefined) updateData.roleId = roleId;
  if (password) updateData.passwordHash = await hashPassword(password);

  const user = await prisma.user.update({
    where: { id: req.params.id },
    data: updateData,
    include: { role: { select: { id: true, name: true, label: true } } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'UPDATE', entity: 'User', entityId: user.id },
  });

  return success(res, sanitize(user));
}

async function toggleActive(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!user) return error(res, 'User not found', 404);

  const updated = await prisma.user.update({
    where: { id: req.params.id },
    data: { isActive: !user.isActive },
    include: { role: { select: { id: true, name: true, label: true } } },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: updated.isActive ? 'ACTIVATE' : 'DEACTIVATE', entity: 'User', entityId: user.id },
  });

  return success(res, sanitize(updated));
}

async function deleteUser(req, res) {
  const user = await prisma.user.findUnique({ where: { id: req.params.id } });
  if (!user) return error(res, 'User not found', 404);

  await prisma.user.update({ where: { id: req.params.id }, data: { isActive: false } });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'DELETE', entity: 'User', entityId: req.params.id },
  });

  return success(res, { message: 'User deactivated' });
}

function sanitize(user) {
  const { passwordHash, ...rest } = user;
  return rest;
}

module.exports = { listUsers, getUser, createUser, updateUser, toggleActive, deleteUser };
