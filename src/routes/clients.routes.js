const { Router } = require('express');
const {
  listClients, getClient, createClient, updateClient, deleteClient,
  assignService, updateClientService, removeClientService,
  createPortalUser,
} = require('../controllers/clients.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');
const upload = require('../config/multer');

const router = Router();

router.use(authenticate);

router.get('/', requirePermission('view_clients'), listClients);
router.get('/:id', requirePermission('view_clients'), getClient);
router.post('/', requirePermission('manage_clients'), upload.single('logo'), createClient);
router.put('/:id', requirePermission('manage_clients'), upload.single('logo'), updateClient);
router.delete('/:id', requirePermission('manage_clients'), deleteClient);

router.post('/:id/portal-user', requirePermission('manage_clients'), createPortalUser);

router.post('/:id/services', requirePermission('assign_services'), assignService);
router.put('/:id/services/:sid', requirePermission('assign_services'), updateClientService);
router.delete('/:id/services/:sid', requirePermission('assign_services'), removeClientService);

module.exports = router;
