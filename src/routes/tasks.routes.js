const { Router } = require('express');
const {
  getKanbanBoard, listTasks, getTask, createTask, updateTask, deleteTask,
  changeTaskStatus, assignTask, transferTask, getTaskHistory,
  listComments, createComment, updateComment, deleteComment,
} = require('../controllers/tasks.controller');
const { startTimer, stopTimer, getActiveTimer, getTaskLogs, forceStopTimer } = require('../controllers/timelog.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = Router();

router.use(authenticate);

router.get('/kanban',               requirePermission('view_tasks'),   getKanbanBoard);
router.get('/',                     requirePermission('view_tasks'),   listTasks);

// Timer routes (must be before /:id to prevent path conflicts)
router.get('/timer/active',              requirePermission('view_tasks'),   getActiveTimer);
router.post('/timer/:logId/force-stop',  requirePermission('manage_tasks'), forceStopTimer);
router.get('/:id',                  requirePermission('view_tasks'),   getTask);
router.post('/:taskId/timer/start',      requirePermission('view_tasks'),   startTimer);
router.post('/:taskId/timer/stop',       requirePermission('view_tasks'),   stopTimer);
router.get('/:taskId/timelogs',          requirePermission('view_tasks'),   getTaskLogs);
router.post('/',                    requirePermission('create_tasks'), createTask);
router.put('/:id',                  requirePermission('manage_tasks'), updateTask);
router.delete('/:id',               requirePermission('manage_tasks'), deleteTask);
router.patch('/:id/status',         requirePermission('view_tasks'),   changeTaskStatus);
router.patch('/:id/assign',         requirePermission('assign_tasks'), assignTask);
router.patch('/:id/transfer',       requirePermission('view_tasks'),   transferTask);
router.get('/:id/history',          requirePermission('view_tasks'),   getTaskHistory);
router.get('/:id/comments',         requirePermission('view_tasks'),   listComments);
router.post('/:id/comments',        requirePermission('view_tasks'),   createComment);
router.put('/:id/comments/:cid',    requirePermission('view_tasks'),   updateComment);
router.delete('/:id/comments/:cid', requirePermission('view_tasks'),   deleteComment);

module.exports = router;
