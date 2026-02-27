const prisma = require('../config/db');

/**
 * Returns Monday 00:00:00 UTC and Sunday 23:59:59.999 UTC
 * for the week containing the given date.
 */
function getWeekBounds(date) {
  const d = new Date(date);
  // getUTCDay(): 0=Sun, 1=Mon … 6=Sat
  const day = d.getUTCDay(); // 0-6
  const diffToMonday = day === 0 ? -6 : 1 - day;

  const weekStart = new Date(d);
  weekStart.setUTCDate(d.getUTCDate() + diffToMonday);
  weekStart.setUTCHours(0, 0, 0, 0);

  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);
  weekEnd.setUTCHours(23, 59, 59, 999);

  return { weekStart, weekEnd };
}

/**
 * Returns the appropriate reviewerId for a given userId based on role hierarchy:
 *   employee  → team lead in their team (isLead=true) → fallback first active manager
 *   team_lead → first active manager
 *   manager   → first active admin
 *   admin     → null
 */
async function getReviewerId(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });
  if (!user) return null;

  const roleName = user.role?.name;

  if (roleName === 'employee') {
    // Find a team lead in one of the user's teams (sorted by team name for determinism)
    const memberships = await prisma.teamMember.findMany({
      where: { userId },
      include: {
        team: {
          include: {
            members: {
              where: { isLead: true, userId: { not: userId } },
              include: { user: { include: { role: true } } },
            },
          },
        },
      },
      orderBy: { team: { name: 'asc' } },
    });

    for (const m of memberships) {
      const lead = m.team.members.find((tm) => tm.user?.isActive);
      if (lead) return lead.userId;
    }

    // Fall through to first active manager
    const manager = await prisma.user.findFirst({
      where: { isActive: true, role: { name: 'manager' } },
      orderBy: { createdAt: 'asc' },
    });
    return manager?.id || null;
  }

  if (roleName === 'team_lead') {
    const manager = await prisma.user.findFirst({
      where: { isActive: true, role: { name: 'manager' } },
      orderBy: { createdAt: 'asc' },
    });
    return manager?.id || null;
  }

  if (roleName === 'manager') {
    const admin = await prisma.user.findFirst({
      where: { isActive: true, role: { name: 'admin' } },
      orderBy: { createdAt: 'asc' },
    });
    return admin?.id || null;
  }

  // admin or unknown → null
  return null;
}

/**
 * True if now is past end-of-Monday after the work week
 */
function isDeadlinePassed(weekEnd) {
  const deadline = new Date(weekEnd);
  deadline.setUTCDate(deadline.getUTCDate() + 1); // next Monday
  deadline.setUTCHours(23, 59, 59, 999);
  return new Date() > deadline;
}

module.exports = { getWeekBounds, getReviewerId, isDeadlinePassed };
