const { Router } = require('express');
const {
  listTeams, getTeam, createTeam, updateTeam, deleteTeam,
  addTeamMember, updateTeamMember, removeTeamMember, getMyTeams,
} = require('../controllers/teams.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/rbac');

const router = Router();

router.use(authenticate);

router.get('/my',                     requirePermission('view_teams'),   getMyTeams);
router.get('/',                       requirePermission('view_teams'),   listTeams);
router.get('/:id',                    requirePermission('view_teams'),   getTeam);
router.post('/',                      requirePermission('manage_teams'), createTeam);
router.put('/:id',                    requirePermission('manage_teams'), updateTeam);
router.delete('/:id',                 requirePermission('manage_teams'), deleteTeam);
router.post('/:id/members',           requirePermission('manage_teams'), addTeamMember);
router.put('/:id/members/:userId',    requirePermission('manage_teams'), updateTeamMember);
router.delete('/:id/members/:userId', requirePermission('manage_teams'), removeTeamMember);

module.exports = router;
