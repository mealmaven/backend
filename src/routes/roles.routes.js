const { Router } = require('express');
const { listRoles, getAllPermissions, getRolePermissions, updateRolePermissions } = require('../controllers/roles.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = Router();

router.use(authenticate, requirePermission('manage_roles'));

router.get('/', listRoles);
router.get('/permissions', getAllPermissions);
router.get('/:id/permissions', getRolePermissions);
router.put('/:id/permissions', updateRolePermissions);

module.exports = router;
