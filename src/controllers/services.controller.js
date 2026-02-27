const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');

async function listServices(req, res) {
  const services = await prisma.service.findMany({ orderBy: { createdAt: 'desc' } });
  return success(res, services);
}

async function getService(req, res) {
  const service = await prisma.service.findUnique({ where: { id: req.params.id } });
  if (!service) return error(res, 'Service not found', 404);
  return success(res, service);
}

async function createService(req, res) {
  const { name, description, iconName, color } = req.body;
  if (!name) return error(res, 'Name required');

  const service = await prisma.service.create({ data: { name, description, iconName, color } });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'CREATE', entity: 'Service', entityId: service.id },
  });

  return success(res, service, 201);
}

async function updateService(req, res) {
  const { name, description, iconName, color, isActive } = req.body;
  const updateData = {};
  if (name !== undefined) updateData.name = name;
  if (description !== undefined) updateData.description = description;
  if (iconName !== undefined) updateData.iconName = iconName;
  if (color !== undefined) updateData.color = color;
  if (isActive !== undefined) updateData.isActive = isActive;

  const service = await prisma.service.update({ where: { id: req.params.id }, data: updateData });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'UPDATE', entity: 'Service', entityId: service.id },
  });

  return success(res, service);
}

async function deleteService(req, res) {
  await prisma.service.update({ where: { id: req.params.id }, data: { isActive: false } });
  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'DELETE', entity: 'Service', entityId: req.params.id },
  });
  return success(res, { message: 'Service deactivated' });
}

module.exports = { listServices, getService, createService, updateService, deleteService };
