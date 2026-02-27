const prisma = require('../config/db');
const { comparePassword } = require('../utils/password');
const { signAccessToken, signRefreshToken, verifyToken } = require('../utils/jwt');
const { success, error } = require('../utils/apiResponse');
const { v4: uuidv4 } = require('uuid');

async function login(req, res) {
  const { email, password } = req.body;
  if (!email || !password) return error(res, 'Email and password required');

  const user = await prisma.user.findUnique({
    where: { email },
    include: {
      role: {
        include: {
          rolePermissions: {
            where: { granted: true },
            include: { permission: true },
          },
        },
      },
    },
  });

  if (!user || !user.isActive) return error(res, 'Invalid credentials', 401);

  const valid = await comparePassword(password, user.passwordHash);
  if (!valid) return error(res, 'Invalid credentials', 401);

  const permissions = user.role.rolePermissions.map((rp) => rp.permission.key);
  const payload = { userId: user.id, roleId: user.roleId };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken({ userId: user.id, jti: uuidv4() });

  // Persist refresh token (7 days)
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  await prisma.refreshToken.create({
    data: { token: refreshToken, userId: user.id, expiresAt },
  });

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  return success(res, {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      avatarUrl: user.avatarUrl,
      role: { id: user.role.id, name: user.role.name, label: user.role.label },
      permissions,
    },
  });
}

async function refresh(req, res) {
  const { refreshToken } = req.body;
  if (!refreshToken) return error(res, 'Refresh token required');

  let decoded;
  try {
    decoded = verifyToken(refreshToken);
  } catch {
    return error(res, 'Invalid refresh token', 401);
  }

  const stored = await prisma.refreshToken.findUnique({ where: { token: refreshToken } });
  if (!stored || stored.expiresAt < new Date()) {
    return error(res, 'Refresh token expired', 401);
  }

  const accessToken = signAccessToken({ userId: decoded.userId, roleId: decoded.roleId });
  return success(res, { accessToken });
}

async function logout(req, res) {
  const { refreshToken } = req.body;
  if (refreshToken) {
    await prisma.refreshToken.deleteMany({ where: { token: refreshToken } });
  }
  return success(res, { message: 'Logged out' });
}

async function me(req, res) {
  const user = req.user;
  return success(res, {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    role: { id: user.role.id, name: user.role.name, label: user.role.label },
    permissions: req.permissions,
  });
}

module.exports = { login, refresh, logout, me };
