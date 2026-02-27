const { verifyToken } = require('../utils/jwt');
const prisma = require('../config/db');
const { error } = require('../utils/apiResponse');

async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return error(res, 'Unauthorized', 401);
  }

  const token = authHeader.split(' ')[1];
  let decoded;
  try {
    decoded = verifyToken(token);
  } catch {
    return error(res, 'Invalid or expired token', 401);
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.userId },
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

  if (!user || !user.isActive) {
    return error(res, 'Unauthorized', 401);
  }

  req.user = user;
  req.permissions = user.role.rolePermissions.map((rp) => rp.permission.key);
  next();
}

module.exports = { authenticate };
