const { Router } = require('express');
const { authenticate } = require('../middleware/auth');
const { getDashboardStats } = require('../controllers/dashboard.controller');

const router = Router();

router.get('/stats', authenticate, getDashboardStats);

module.exports = router;
