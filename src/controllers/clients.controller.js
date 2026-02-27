const prisma = require('../config/db');
const { success, error } = require('../utils/apiResponse');
const { hashPassword, generatePassword } = require('../utils/password');

function parseContactName(primaryContact) {
  const parts = (primaryContact || '').trim().split(/\s+/);
  return {
    firstName: parts[0] || 'Portal',
    lastName: parts.slice(1).join(' ') || 'User',
  };
}

async function listClients(req, res) {
  const { search, industry, country } = req.query;
  const where = {};

  // Clients can only see their own client
  if (req.user.role.name === 'client') {
    const clientUser = await prisma.clientUser.findUnique({ where: { userId: req.user.id } });
    if (!clientUser) return success(res, []);
    where.id = clientUser.clientId;
  } else {
    if (search) {
      where.OR = [
        { businessName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (industry) where.industry = industry;
    if (country) where.country = country;
  }

  const clients = await prisma.client.findMany({
    where,
    include: {
      clientServices: { include: { service: true } },
      clientUsers: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
    },
    orderBy: { createdAt: 'desc' },
  });
  return success(res, clients);
}

async function getClient(req, res) {
  const client = await prisma.client.findUnique({
    where: { id: req.params.id },
    include: {
      clientServices: { include: { service: true } },
      clientUsers: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
    },
  });
  if (!client) return error(res, 'Client not found', 404);

  // Client role: only own client
  if (req.user.role.name === 'client') {
    const cu = await prisma.clientUser.findUnique({ where: { userId: req.user.id } });
    if (!cu || cu.clientId !== client.id) return error(res, 'Forbidden', 403);
  }

  return success(res, client);
}

async function createClient(req, res) {
  const { businessName, primaryContact, email, phone, address, city, country, industry, description } = req.body;
  if (!businessName) return error(res, 'Business name required');

  const logoUrl = req.file ? `/uploads/logos/${req.file.filename}` : null;

  let client = await prisma.client.create({
    data: { businessName, logoUrl, primaryContact, email, phone, address, city, country, industry, description },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'CREATE', entity: 'Client', entityId: client.id },
  });

  if (!email) {
    return success(res, { client, portalCredentials: null }, 201);
  }

  // Check email conflict
  const existingUser = await prisma.user.findUnique({ where: { email } });
  if (existingUser) {
    client = await prisma.client.findUnique({
      where: { id: client.id },
      include: {
        clientUsers: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
      },
    });
    return success(res, {
      client,
      portalCredentials: null,
      warning: `A user with email "${email}" already exists. Portal login was not created.`,
    }, 201);
  }

  // Look up client role
  const clientRole = await prisma.role.findUnique({ where: { name: 'client' } });
  if (!clientRole) {
    return error(res, 'Client role not found — run seeds before creating portal users', 500);
  }

  const plainPassword = generatePassword();
  const hashedPassword = await hashPassword(plainPassword);
  const { firstName, lastName } = parseContactName(primaryContact);

  const portalUser = await prisma.user.create({
    data: { firstName, lastName, email, passwordHash: hashedPassword, roleId: clientRole.id },
  });

  await prisma.clientUser.create({
    data: { clientId: client.id, userId: portalUser.id },
  });

  client = await prisma.client.findUnique({
    where: { id: client.id },
    include: {
      clientUsers: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
    },
  });

  return success(res, { client, portalCredentials: { email, password: plainPassword } }, 201);
}

async function updateClient(req, res) {
  const { businessName, primaryContact, email, phone, address, city, country, industry, description, isActive } = req.body;
  const updateData = {};
  if (businessName !== undefined) updateData.businessName = businessName;
  if (primaryContact !== undefined) updateData.primaryContact = primaryContact;
  if (email !== undefined) updateData.email = email;
  if (phone !== undefined) updateData.phone = phone;
  if (address !== undefined) updateData.address = address;
  if (city !== undefined) updateData.city = city;
  if (country !== undefined) updateData.country = country;
  if (industry !== undefined) updateData.industry = industry;
  if (description !== undefined) updateData.description = description;
  if (isActive !== undefined) updateData.isActive = isActive === 'true' || isActive === true;
  if (req.file) updateData.logoUrl = `/uploads/logos/${req.file.filename}`;

  const client = await prisma.client.update({ where: { id: req.params.id }, data: updateData });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'UPDATE', entity: 'Client', entityId: client.id },
  });

  return success(res, client);
}

async function deleteClient(req, res) {
  await prisma.client.update({ where: { id: req.params.id }, data: { isActive: false } });
  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'DELETE', entity: 'Client', entityId: req.params.id },
  });
  return success(res, { message: 'Client deactivated' });
}

async function assignService(req, res) {
  const { serviceId, status, startDate, endDate, notes } = req.body;
  if (!serviceId) return error(res, 'serviceId required');

  const existing = await prisma.clientService.findUnique({
    where: { clientId_serviceId: { clientId: req.params.id, serviceId } },
  });
  if (existing) return error(res, 'Service already assigned to this client');

  const cs = await prisma.clientService.create({
    data: {
      clientId: req.params.id,
      serviceId,
      status: status || 'ACTIVE',
      startDate: startDate ? new Date(startDate) : null,
      endDate: endDate ? new Date(endDate) : null,
      notes,
    },
    include: { service: true },
  });

  return success(res, cs, 201);
}

async function updateClientService(req, res) {
  const { status, startDate, endDate, notes } = req.body;
  const cs = await prisma.clientService.findUnique({
    where: { clientId_serviceId: { clientId: req.params.id, serviceId: req.params.sid } },
  });
  if (!cs) return error(res, 'Assignment not found', 404);

  const updated = await prisma.clientService.update({
    where: { clientId_serviceId: { clientId: req.params.id, serviceId: req.params.sid } },
    data: {
      status: status || cs.status,
      startDate: startDate ? new Date(startDate) : cs.startDate,
      endDate: endDate ? new Date(endDate) : cs.endDate,
      notes: notes !== undefined ? notes : cs.notes,
    },
    include: { service: true },
  });

  return success(res, updated);
}

async function removeClientService(req, res) {
  await prisma.clientService.delete({
    where: { clientId_serviceId: { clientId: req.params.id, serviceId: req.params.sid } },
  });
  return success(res, { message: 'Service removed from client' });
}

async function createPortalUser(req, res) {
  const client = await prisma.client.findUnique({
    where: { id: req.params.id },
    include: { clientUsers: true },
  });
  if (!client) return error(res, 'Client not found', 404);
  if (client.clientUsers.length > 0) return error(res, 'Portal user already exists for this client', 400);
  if (!client.email) return error(res, 'Client has no email — add an email first', 400);

  const existingUser = await prisma.user.findUnique({ where: { email: client.email } });
  if (existingUser) return error(res, `A user with email "${client.email}" already exists`, 400);

  const clientRole = await prisma.role.findUnique({ where: { name: 'client' } });
  if (!clientRole) return error(res, 'Client role not found — run seeds before creating portal users', 500);

  const plainPassword = generatePassword();
  const hashedPassword = await hashPassword(plainPassword);
  const { firstName, lastName } = parseContactName(client.primaryContact);

  const portalUser = await prisma.user.create({
    data: { firstName, lastName, email: client.email, passwordHash: hashedPassword, roleId: clientRole.id },
  });

  await prisma.clientUser.create({
    data: { clientId: client.id, userId: portalUser.id },
  });

  await prisma.auditLog.create({
    data: { userId: req.user.id, action: 'CREATE', entity: 'ClientUser', entityId: client.id },
  });

  return success(res, { portalCredentials: { email: client.email, password: plainPassword } }, 201);
}

module.exports = {
  listClients, getClient, createClient, updateClient, deleteClient,
  assignService, updateClientService, removeClientService,
  createPortalUser,
};
