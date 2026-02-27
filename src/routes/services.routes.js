const { Router } = require('express');
const { listServices, getService, createService, updateService, deleteService } = require('../controllers/services.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = Router();

router.use(authenticate);

router.get('/', requirePermission('view_services'), listServices);
router.get('/:id', requirePermission('view_services'), getService);
router.post('/', requirePermission('manage_services'), createService);
router.put('/:id', requirePermission('manage_services'), updateService);
router.delete('/:id', requirePermission('manage_services'), deleteService);

module.exports = router;
