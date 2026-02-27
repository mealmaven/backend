const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seeding database...');

  // Permissions
  const permissions = [
    { key: 'view_clients',    label: 'View Clients',     group: 'Clients' },
    { key: 'manage_clients',  label: 'Manage Clients',   group: 'Clients' },
    { key: 'view_services',   label: 'View Services',    group: 'Services' },
    { key: 'manage_services', label: 'Manage Services',  group: 'Services' },
    { key: 'view_users',      label: 'View Users',       group: 'Users' },
    { key: 'manage_users',    label: 'Manage Users',     group: 'Users' },
    { key: 'manage_roles',    label: 'Manage Roles',     group: 'Users' },
    { key: 'assign_services', label: 'Assign Services',  group: 'Services' },
    { key: 'view_reports',    label: 'View Reports',     group: 'Reports' },
    { key: 'view_tasks',      label: 'View Tasks',       group: 'Tasks' },
    { key: 'create_tasks',    label: 'Create Tasks',     group: 'Tasks' },
    { key: 'manage_tasks',    label: 'Manage Tasks',     group: 'Tasks' },
    { key: 'assign_tasks',    label: 'Assign Tasks',     group: 'Tasks' },
    { key: 'view_teams',         label: 'View Teams',         group: 'Teams' },
    { key: 'manage_teams',       label: 'Manage Teams',       group: 'Teams' },
    { key: 'view_timesheets',    label: 'View Timesheets',    group: 'Timesheets' },
    { key: 'approve_timesheets', label: 'Approve Timesheets', group: 'Timesheets' },
    { key: 'manage_timesheets',  label: 'Manage Timesheets',  group: 'Timesheets' },
  ];

  const createdPerms = {};
  for (const perm of permissions) {
    const p = await prisma.permission.upsert({
      where: { key: perm.key },
      update: {},
      create: perm,
    });
    createdPerms[perm.key] = p.id;
  }
  console.log('✓ Permissions created');

  // Roles
  const roles = [
    {
      name: 'admin',
      label: 'Admin',
      description: 'Full system access',
      isSystem: true,
      permissions: Object.keys(createdPerms),
    },
    {
      name: 'manager',
      label: 'Manager',
      description: 'Can manage clients, assign services, view users',
      isSystem: true,
      permissions: ['view_clients', 'manage_clients', 'view_services', 'manage_services', 'view_users', 'assign_services', 'view_reports', 'view_tasks', 'create_tasks', 'manage_tasks', 'assign_tasks', 'view_teams', 'view_timesheets', 'approve_timesheets', 'manage_timesheets'],
    },
    {
      name: 'team_lead',
      label: 'Team Lead',
      description: 'Can view clients/services, limited user visibility',
      isSystem: true,
      permissions: ['view_clients', 'view_services', 'view_users', 'view_reports', 'view_tasks', 'create_tasks', 'assign_tasks', 'view_teams', 'view_timesheets', 'approve_timesheets'],
    },
    {
      name: 'employee',
      label: 'Employee',
      description: 'Can view services; no client/user management',
      isSystem: true,
      permissions: ['view_services', 'view_clients', 'view_tasks', 'create_tasks', 'view_teams', 'view_timesheets'],
    },
    {
      name: 'client',
      label: 'Client',
      description: 'Portal access — sees own account + services only',
      isSystem: true,
      permissions: ['view_clients', 'view_services', 'view_tasks', 'create_tasks'],
    },
  ];

  const createdRoles = {};
  for (const roleData of roles) {
    const { permissions: rolePerms, ...roleFields } = roleData;
    const role = await prisma.role.upsert({
      where: { name: roleFields.name },
      update: { label: roleFields.label, description: roleFields.description },
      create: roleFields,
    });
    createdRoles[roleFields.name] = role.id;

    // Assign permissions
    for (const permKey of rolePerms) {
      const permId = createdPerms[permKey];
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
        update: { granted: true },
        create: { roleId: role.id, permissionId: permId, granted: true },
      });
    }
  }
  console.log('✓ Roles created');

  // Admin user
  const passwordHash = await bcrypt.hash('Admin@123', 10);
  await prisma.user.upsert({
    where: { email: 'admin@admin.com' },
    update: {},
    create: {
      firstName: 'Super',
      lastName: 'Admin',
      email: 'admin@admin.com',
      passwordHash,
      roleId: createdRoles['admin'],
      isActive: true,
    },
  });
  console.log('✓ Admin user created: admin@admin.com / Admin@123');

  console.log('✅ Seed complete!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
