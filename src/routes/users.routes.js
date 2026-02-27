const { Router } = require('express');
const { listUsers, getUser, createUser, updateUser, toggleActive, deleteUser } = require('../controllers/users.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = Router();

router.use(authenticate);

router.get('/', requirePermission('view_users'), listUsers);
router.get('/:id', requirePermission('view_users'), getUser);
router.post('/', requirePermission('manage_users'), createUser);
router.put('/:id', requirePermission('manage_users'), updateUser);
router.patch('/:id/toggle-active', requirePermission('manage_users'), toggleActive);
router.delete('/:id', requirePermission('manage_users'), deleteUser);

module.exports = router;
