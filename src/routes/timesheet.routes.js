const { Router } = require('express');
const {
  getMyTimesheet, addManualEntry, updateEntry, deleteEntry,
  submitTimesheet, getPendingTimesheets, listAllTimesheets,
  getTimesheetById, approveTimesheet, rejectTimesheet, unlockTimesheet,
} = require('../controllers/timesheet.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = Router();

router.use(authenticate);

router.get('/my',              requirePermission('view_timesheets'),    getMyTimesheet);
router.post('/my/entries',     requirePermission('view_timesheets'),    addManualEntry);
router.put('/entries/:eid',    requirePermission('view_timesheets'),    updateEntry);
router.delete('/entries/:eid', requirePermission('view_timesheets'),    deleteEntry);
router.get('/pending',         requirePermission('approve_timesheets'), getPendingTimesheets);
router.get('/',                requirePermission('manage_timesheets'),  listAllTimesheets);
router.get('/:id',             requirePermission('view_timesheets'),    getTimesheetById);
router.post('/:id/submit',     requirePermission('view_timesheets'),    submitTimesheet);
router.post('/:id/approve',    requirePermission('approve_timesheets'), approveTimesheet);
router.post('/:id/reject',     requirePermission('approve_timesheets'), rejectTimesheet);
router.post('/:id/unlock',     requirePermission('manage_timesheets'),  unlockTimesheet);

module.exports = router;
