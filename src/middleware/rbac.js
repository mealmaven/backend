const { error } = require('../utils/apiResponse');

function requirePermission(...keys) {
  return (req, res, next) => {
    const hasAll = keys.every((key) => req.permissions.includes(key));
    if (!hasAll) {
      return error(res, 'Forbidden', 403);
    }
    next();
  };
}

module.exports = { requirePermission };
