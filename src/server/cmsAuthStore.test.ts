import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CmsAuthStore } from './cmsAuthStore.ts';

async function createTempStore(
  envOverride?: () => { username: string; password: string; email?: string }
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cms-auth-test-'));
  const filePath = path.join(dir, 'cms-staff-auth.json');
  const store = new CmsAuthStore({
    filePath,
    sessionSecret: 'test-session-secret-key',
    getEnvCredentials: envOverride ?? (() => ({ username: '', password: '' })),
  });
  return { store, dir, filePath };
}

test('CmsAuthStore one-time Super Admin claim hashes password, locks setup, and issues verified sessions', async () => {
  const { store, dir, filePath } = await createTempStore();
  try {
    const initialStatus = await store.getAuthStatus();
    assert.equal(initialStatus.initialized, false);

    const claimed = await store.claimInitialSuperAdmin({
      username: 'SuperAdmin',
      password: 'StrongPassword!2026',
      displayName: 'Chief Administrator',
      email: 'mnsimhasima@gmail.com',
    });

    assert.equal(claimed.user.username, 'superadmin');
    assert.equal(claimed.user.role, 'admin');
    assert.equal(claimed.user.isSuperAdmin, true);
    assert.ok(claimed.token.startsWith('cms.'));

    // Ensure plaintext password is never written to disk
    const rawFile = await fs.readFile(filePath, 'utf-8');
    assert.equal(rawFile.includes('StrongPassword!2026'), false);

    // Setup route is locked once claimed
    await assert.rejects(
      () =>
        store.claimInitialSuperAdmin({
          username: 'hacker',
          password: 'AnotherPassword123',
        }),
      /already been initialized/i
    );

    // Valid login works; wrong password fails
    const loginOk = await store.authenticate('superadmin', 'StrongPassword!2026');
    assert.equal(loginOk?.user.id, claimed.user.id);
    const loginBad = await store.authenticate('superadmin', 'WrongPassword!2026');
    assert.equal(loginBad, null);

    // Session token verifies and revokes cleanly on logout
    const verified = await store.verifySessionToken(claimed.token);
    assert.equal(verified?.role, 'admin');
    store.revokeSessionToken(claimed.token);
    const afterLogout = await store.verifySessionToken(claimed.token);
    assert.equal(afterLogout, null);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Super Admin can create, modify password/role, disable, and delete staff users with immediate session enforcement', async () => {
  const { store, dir } = await createTempStore();
  try {
    const superAdmin = await store.claimInitialSuperAdmin({
      username: 'owneradmin',
      password: 'OwnerPassword#99',
    });

    // Create an Editor account
    const editor = await store.createUser(
      {
        username: 'ravi.editor',
        password: 'EditorPass#123',
        displayName: 'Ravi Kumar',
        email: 'ravi@constitutionlaw.org',
        role: 'editor',
      },
      superAdmin.user.username
    );
    assert.equal(editor.role, 'editor');
    assert.equal(editor.isSuperAdmin, false);

    // Editor signs in and gets verified editor token
    const editorLogin = await store.authenticate('ravi.editor', 'EditorPass#123');
    assert.ok(editorLogin);
    assert.equal(editorLogin.user.role, 'editor');

    // Super Admin changes role to reviewer and resets password
    await store.updateUser(
      editor.id,
      { role: 'reviewer', password: 'NewReviewerPass#456' },
      superAdmin.user.id
    );

    // Existing session immediately reflects updated role
    const verifiedAfterRoleChange = await store.verifySessionToken(editorLogin.token);
    assert.equal(verifiedAfterRoleChange?.role, 'reviewer');

    // Old password rejected, new password accepted
    assert.equal(await store.authenticate('ravi.editor', 'EditorPass#123'), null);
    const relogin = await store.authenticate('ravi.editor', 'NewReviewerPass#456');
    assert.equal(relogin?.user.role, 'reviewer');

    // Disabling user immediately invalidates their active session
    await store.updateUser(editor.id, { active: false }, superAdmin.user.id);
    assert.equal(await store.verifySessionToken(relogin!.token), null);

    // Deleting staff user works; deleting Super Admin is blocked
    await store.deleteUser(editor.id, superAdmin.user.id);
    await assert.rejects(
      () => store.deleteUser(superAdmin.user.id, 'other-admin'),
      /cannot be deleted/i
    );
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('Environment-configured Super Admin credentials override claimed state and authenticate directly', async () => {
  const { store, dir } = await createTempStore(() => ({
    username: 'chiefadmin',
    password: 'EnvSecretPassword!2026',
    email: 'mnsimhasima@gmail.com',
  }));
  try {
    const status = await store.getAuthStatus();
    assert.equal(status.initialized, true);
    assert.equal(status.superAdminEnvManaged, true);

    const auth = await store.authenticate('chiefadmin', 'EnvSecretPassword!2026');
    assert.ok(auth);
    assert.equal(auth.user.isSuperAdmin, true);
    assert.equal(auth.user.role, 'admin');

    const verified = await store.verifySessionToken(auth.token);
    assert.equal(verified?.username, 'chiefadmin');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
