'use strict';

process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.JWT_SECRET = 'test-jwt-secret-step3-auth-rbac-987654';
process.env.APPROVAL_SECRET = 'test-approval-secret-step3-auth-rbac-987654';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const supertest = require('supertest');
const { runMigrations } = require('../src/db/migrator');
const { seedDatabase } = require('../src/db/seed');
const { closeDb } = require('../src/db/postgres');
const { createApp } = require('../src/app');

describe('Step 3: Authentication, Staff Accounts, Configurable Roles & RBAC', () => {
  let request;
  let ownerToken;
  let ownerId;

  before(async () => {
    await runMigrations();
    await seedDatabase({
      shopName: 'Step3 Retail Test Shop',
      ownerUsername: 'owner',
      ownerEmail: 'owner@step3shop.in',
      ownerPassword: 'OwnerPassword123!',
      ownerPin: '4321',
    });
    request = supertest(createApp());
  });

  after(async () => {
    await closeDb();
  });

  it('supports Email/Password login, Profile updates, Forgot Password & Single-Use Token Reset', async () => {
    const loginRes = await request
      .post('/api/v1/auth/login')
      .send({ username: 'owner@step3shop.in', password: 'OwnerPassword123!' });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.user.role_key, 'owner');
    ownerToken = loginRes.body.data.token;
    ownerId = loginRes.body.data.user.id;

    const profRes = await request
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ full_name: 'Rajesh Owner', phone: '9811223344' });
    assert.equal(profRes.status, 200);
    assert.equal(profRes.body.data.full_name, 'Rajesh Owner');

    const forgotRes = await request
      .post('/api/v1/auth/forgot-password')
      .send({ identifier: 'owner@step3shop.in', owner_pin: '4321' });
    assert.equal(forgotRes.status, 200);
    const resetToken = forgotRes.body.data.reset_token;
    assert.ok(resetToken && resetToken.length >= 32);

    const resetRes = await request
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, new_password: 'NewOwnerPassword123!' });
    assert.equal(resetRes.status, 200);

    const oldMe = await request.get('/api/v1/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(oldMe.status, 401);

    const reuseRes = await request
      .post('/api/v1/auth/reset-password')
      .send({ token: resetToken, new_password: 'AnotherPassword123!' });
    assert.equal(reuseRes.status, 400);

    const relogin = await request
      .post('/api/v1/auth/login')
      .send({ username: 'owner', password: 'NewOwnerPassword123!' });
    assert.equal(relogin.status, 200);
    ownerToken = relogin.body.data.token;
  });

  it('manages Roles, 14 Permission Categories, Inventory Staff, Deactivation & Privilege Guards', async () => {
    const [schemaRes, rolesRes] = await Promise.all([
      request.get('/api/v1/roles/schema').set('Authorization', `Bearer ${ownerToken}`),
      request.get('/api/v1/roles').set('Authorization', `Bearer ${ownerToken}`),
    ]);
    assert.equal(schemaRes.status, 200);
    assert.equal(schemaRes.body.data.length, 14);
    const roleKeys = rolesRes.body.data.map((r) => r.role_key);
    assert.ok(roleKeys.includes('owner') && roleKeys.includes('manager'));
    assert.ok(roleKeys.includes('sales_staff') && roleKeys.includes('inventory_staff'));

    const customRoleRes = await request
      .post('/api/v1/roles')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Senior Billing Lead',
        description: 'Counter lead with returns & dashboard view',
        permissions: { dashboard: { read: true }, pos: { sell: true, process_return: true }, sales: { read: true } },
      });
    assert.equal(customRoleRes.status, 201);
    const customRoleId = customRoleRes.body.data.id;

    const ownerRole = rolesRes.body.data.find((r) => r.role_key === 'owner');
    const blockOwnerEdit = await request
      .put(`/api/v1/roles/${ownerRole.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ permissions: { dashboard: { read: false } } });
    assert.equal(blockOwnerEdit.status, 403);

    const invStaffRes = await request
      .post('/api/v1/staff')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        username: 'godown_amit',
        email: 'amit@step3shop.in',
        phone: '9822334455',
        full_name: 'Amit Godown',
        password: 'InvPassword123!',
        role_key: 'inventory_staff',
      });
    assert.equal(invStaffRes.status, 201);
    const amitId = invStaffRes.body.data.id;

    const amitLogin = await request
      .post('/api/v1/auth/login')
      .send({ username: 'amit@step3shop.in', password: 'InvPassword123!' });
    assert.equal(amitLogin.status, 200);
    const amitToken = amitLogin.body.data.token;

    const bcGen = await request.post('/api/v1/barcodes/generate').set('Authorization', `Bearer ${amitToken}`).send({ count: 1 });
    assert.equal(bcGen.status, 200);
    const blockReports = await request.get('/api/v1/reports/profit').set('Authorization', `Bearer ${amitToken}`);
    assert.equal(blockReports.status, 403);
    const blockRoleEdit = await request.put(`/api/v1/roles/${customRoleId}`).set('Authorization', `Bearer ${amitToken}`).send({ name: 'Hacked' });
    assert.equal(blockRoleEdit.status, 403);

    const detailRes = await request.get(`/api/v1/staff/${amitId}`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.active_sessions.length, 1);

    const pwResetRes = await request
      .post(`/api/v1/staff/${amitId}/reset-password`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ new_password: 'ResetAmitPassword123!', generate_reset_link: true });
    assert.equal(pwResetRes.status, 200);
    assert.ok(pwResetRes.body.data.reset_token);

    const revokedCheck = await request.get('/api/v1/auth/me').set('Authorization', `Bearer ${amitToken}`);
    assert.equal(revokedCheck.status, 401);

    const deactRes = await request
      .patch(`/api/v1/staff/${amitId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ is_active: false });
    assert.equal(deactRes.status, 200);

    const disabledLogin = await request
      .post('/api/v1/auth/login')
      .send({ username: 'godown_amit', password: 'ResetAmitPassword123!' });
    assert.equal(disabledLogin.status, 403);
    assert.equal(disabledLogin.body.error.code, 'ACCOUNT_DISABLED');

    const selfDeact = await request
      .patch(`/api/v1/staff/${ownerId}/status`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ is_active: false });
    assert.equal(selfDeact.status, 403);

    const delRole = await request.delete(`/api/v1/roles/${customRoleId}`).set('Authorization', `Bearer ${ownerToken}`);
    assert.equal(delRole.status, 200);

    const logsRes = await request.get('/api/v1/audit-logs?limit=25').set('Authorization', `Bearer ${ownerToken}`);
    const actions = logsRes.body.data.map((a) => a.action);
    assert.ok(actions.includes('ROLE_CREATED') && actions.includes('STAFF_PASSWORD_RESET') && actions.includes('STAFF_DEACTIVATED'));
  });
});
