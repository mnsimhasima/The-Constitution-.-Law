import {
  AlertCircle,
  CheckCircle2,
  Crown,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { StaffRole } from '../../types/backend';
import { ROLE_LABELS } from '../../utils/rbacLogic';
import type { CmsAuthenticatedUser } from './CmsAuthGate';

interface CmsStaffAccountsManagerProps {
  currentCmsUser?: CmsAuthenticatedUser | null;
}

const ROLE_REDIRECT_LABELS: Record<StaffRole, string> = {
  admin: 'Admin Overview',
  editor: 'Books & Structures',
  reviewer: 'Review & Publish',
  security: 'Security & Support',
};

export function CmsStaffAccountsManager({ currentCmsUser }: CmsStaffAccountsManagerProps) {
  const [staffUsers, setStaffUsers] = useState<CmsAuthenticatedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // Create form fields
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('editor');
  const [showCreatePassword, setShowCreatePassword] = useState(false);

  // Edit / Password Reset inline state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<StaffRole>('editor');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPassword, setShowEditPassword] = useState(false);

  // Delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Feedback banners
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadStaffUsers = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/cms/auth/users', { cache: 'no-store' });
      const data = (await res.json().catch(() => ({}))) as {
        users?: CmsAuthenticatedUser[];
        error?: string;
      };
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not load CMS staff accounts.');
        return;
      }
      setStaffUsers(Array.isArray(data.users) ? data.users : []);
    } catch {
      setErrorMessage('Failed to reach authentication service.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStaffUsers();
  }, [loadStaffUsers]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setErrorMessage(null);

    if (!username.trim() || !password) {
      setErrorMessage('Username and password are required.');
      return;
    }
    if (password.length < 8) {
      setErrorMessage('Password must be at least 8 characters long.');
      return;
    }

    setCreating(true);
    try {
      const res = await fetch('/api/cms/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
          displayName: displayName.trim() || username.trim(),
          email: email.trim(),
          role,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: CmsAuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setErrorMessage(data.error || 'Could not create CMS staff account.');
        return;
      }

      setNotice(
        `Created CMS account @${data.user.username} (${ROLE_LABELS[data.user.role]}). Signing in will redirect to ${ROLE_REDIRECT_LABELS[data.user.role]}.`
      );
      setDisplayName('');
      setUsername('');
      setPassword('');
      setEmail('');
      setRole('editor');
      await loadStaffUsers();
    } catch {
      setErrorMessage('Could not create CMS account. Please try again.');
    } finally {
      setCreating(false);
    }
  };

  const openEditRow = (target: CmsAuthenticatedUser) => {
    setEditingUserId(target.id);
    setEditDisplayName(target.displayName);
    setEditUsername(target.username);
    setEditEmail(target.email);
    setEditRole(target.role);
    setEditPassword('');
    setShowEditPassword(false);
    setConfirmDeleteId(null);
    setErrorMessage(null);
    setNotice(null);
  };

  const handleSaveEdit = async (target: CmsAuthenticatedUser) => {
    setNotice(null);
    setErrorMessage(null);
    if (editPassword && editPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters long.');
      return;
    }

    setBusyId(target.id);
    try {
      const payload: Record<string, unknown> = {
        displayName: editDisplayName.trim(),
        email: editEmail.trim(),
      };
      if (!target.envManaged) {
        payload.username = editUsername.trim();
      }
      if (!target.isSuperAdmin) {
        payload.role = editRole;
      }
      if (editPassword.trim()) {
        payload.password = editPassword;
      }

      const res = await fetch(`/api/cms/auth/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: CmsAuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setErrorMessage(data.error || 'Could not update staff account.');
        return;
      }

      setEditingUserId(null);
      setEditPassword('');
      setNotice(
        `Updated @${data.user.username}${editPassword.trim() ? ' (including new password)' : ''}.`
      );
      await loadStaffUsers();
    } catch {
      setErrorMessage('Could not save changes. Please try again.');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickRoleChange = async (target: CmsAuthenticatedUser, nextRole: StaffRole) => {
    setNotice(null);
    setErrorMessage(null);
    setBusyId(target.id);
    try {
      const res = await fetch(`/api/cms/auth/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: CmsAuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setErrorMessage(data.error || 'Could not update role.');
        return;
      }
      setNotice(
        `Assigned ${ROLE_LABELS[nextRole]} role to @${data.user.username}. Next login redirects to ${ROLE_REDIRECT_LABELS[nextRole]}.`
      );
      await loadStaffUsers();
    } catch {
      setErrorMessage('Could not update role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleActive = async (target: CmsAuthenticatedUser) => {
    setNotice(null);
    setErrorMessage(null);
    setBusyId(target.id);
    try {
      const res = await fetch(`/api/cms/auth/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !target.active }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: CmsAuthenticatedUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setErrorMessage(data.error || 'Could not update account status.');
        return;
      }
      setNotice(
        `${data.user.active ? 'Enabled' : 'Disabled'} CMS login access for @${data.user.username}.`
      );
      await loadStaffUsers();
    } catch {
      setErrorMessage('Could not update account status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (target: CmsAuthenticatedUser) => {
    setNotice(null);
    setErrorMessage(null);
    setBusyId(target.id);
    try {
      const res = await fetch(`/api/cms/auth/users/${encodeURIComponent(target.id)}`, {
        method: 'DELETE',
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not delete staff account.');
        return;
      }
      setConfirmDeleteId(null);
      setNotice(`Deleted CMS staff account @${target.username}.`);
      await loadStaffUsers();
    } catch {
      setErrorMessage('Could not delete staff account.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[#2563EB]" />
            <h2 className="font-display text-base font-bold text-slate-950">
              CMS Staff Login Credentials &amp; Role Assignment
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Create, modify, reset passwords, assign roles, or delete CMS staff logins. Each user is automatically redirected to their assigned role dashboard on sign-in.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadStaffUsers()}
          disabled={loading}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && (
        <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Create New CMS Staff Account Form */}
      <form
        onSubmit={handleCreateUser}
        className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
      >
        <p className="mb-3 text-xs font-bold text-slate-900">Create New CMS Staff Account</p>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="staff-display-name" className="block text-[11px] font-semibold text-slate-700">
              Display Name *
            </label>
            <input
              id="staff-display-name"
              required
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="e.g. Adv. Priya Rao"
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="staff-username" className="block text-[11px] font-semibold text-slate-700">
              Username *
            </label>
            <input
              id="staff-username"
              required
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="priya.editor"
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-xs outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="staff-password" className="block text-[11px] font-semibold text-slate-700">
              Password * (min 8)
            </label>
            <div className="relative mt-1">
              <input
                id="staff-password"
                required
                minLength={8}
                type={showCreatePassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Strong password"
                className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-8 pl-2.5 text-xs outline-none focus:border-[#2563EB]"
              />
              <button
                type="button"
                onClick={() => setShowCreatePassword((prev) => !prev)}
                aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showCreatePassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="staff-email" className="block text-[11px] font-semibold text-slate-700">
              Email (Optional)
            </label>
            <input
              id="staff-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@constitutionlaw.org"
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs outline-none focus:border-[#2563EB]"
            />
          </div>

          <div>
            <label htmlFor="staff-role" className="block text-[11px] font-semibold text-slate-700">
              Assigned Role *
            </label>
            <select
              id="staff-role"
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-[#2563EB]"
            >
              <option value="editor">Content Editor</option>
              <option value="reviewer">Content Reviewer</option>
              <option value="security">Security &amp; Support</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {creating ? 'Creating…' : 'Create User'}
            </button>
          </div>
        </div>
      </form>

      {/* Staff Accounts Directory Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500">
              <th className="px-4 py-3">Staff Account</th>
              <th className="px-3 py-3">Role &amp; Auto-Redirect</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Last Login</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && staffUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  Loading CMS staff accounts…
                </td>
              </tr>
            ) : staffUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No CMS staff accounts found.
                </td>
              </tr>
            ) : (
              staffUsers.map((account) => {
                const isSelf = currentCmsUser?.id === account.id;
                const isProtected = account.isSuperAdmin || isSelf;
                const isEditing = editingUserId === account.id;
                const isBusy = busyId === account.id;

                return (
                  <tr key={account.id} className="align-top hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <p className="font-semibold text-slate-950">{account.displayName}</p>
                        {account.isSuperAdmin && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            <Crown className="h-3 w-3 text-amber-500" />
                            Super Admin
                          </span>
                        )}
                        {isSelf && (
                          <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                            You
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-slate-600">
                        @{account.username}
                        {account.email ? ` · ${account.email}` : ''}
                      </p>
                      {account.envManaged && (
                        <p className="mt-0.5 text-[10px] text-slate-400">
                          Managed via server environment secrets
                        </p>
                      )}

                      {/* Inline Edit / Password Reset Drawer */}
                      {isEditing && (
                        <div className="mt-3 space-y-2.5 rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                          <div className="flex items-center justify-between">
                            <span className="flex items-center gap-1.5 text-[11px] font-bold text-slate-900">
                              <KeyRound className="h-3.5 w-3.5 text-[#2563EB]" />
                              Edit Account &amp; Reset Password
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingUserId(null)}
                              aria-label="Cancel edit"
                              className="text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="grid gap-2 sm:grid-cols-2">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600">
                                Display Name
                              </label>
                              <input
                                type="text"
                                value={editDisplayName}
                                onChange={(e) => setEditDisplayName(e.target.value)}
                                className="mt-0.5 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs outline-none focus:border-[#2563EB]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600">
                                Username
                              </label>
                              <input
                                type="text"
                                disabled={Boolean(account.envManaged)}
                                value={editUsername}
                                onChange={(e) => setEditUsername(e.target.value)}
                                className="mt-0.5 h-8 w-full rounded-md border border-slate-300 bg-white px-2 font-mono text-xs outline-none focus:border-[#2563EB] disabled:bg-slate-100 disabled:text-slate-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-600">
                                Email
                              </label>
                              <input
                                type="email"
                                value={editEmail}
                                onChange={(e) => setEditEmail(e.target.value)}
                                className="mt-0.5 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs outline-none focus:border-[#2563EB]"
                              />
                            </div>
                            {!account.isSuperAdmin && (
                              <div>
                                <label className="block text-[10px] font-semibold text-slate-600">
                                  Role
                                </label>
                                <select
                                  value={editRole}
                                  onChange={(e) => setEditRole(e.target.value as StaffRole)}
                                  className="mt-0.5 h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold outline-none focus:border-[#2563EB]"
                                >
                                  <option value="editor">Content Editor</option>
                                  <option value="reviewer">Content Reviewer</option>
                                  <option value="security">Security &amp; Support</option>
                                  <option value="admin">Admin</option>
                                </select>
                              </div>
                            )}
                            {!account.envManaged && (
                              <div className="sm:col-span-2">
                                <label className="block text-[10px] font-semibold text-slate-600">
                                  New Password (leave blank to keep current)
                                </label>
                                <div className="relative mt-0.5">
                                  <input
                                    type={showEditPassword ? 'text' : 'password'}
                                    value={editPassword}
                                    onChange={(e) => setEditPassword(e.target.value)}
                                    placeholder="Minimum 8 characters"
                                    className="h-8 w-full rounded-md border border-slate-300 bg-white pr-8 pl-2 text-xs outline-none focus:border-[#2563EB]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowEditPassword((prev) => !prev)}
                                    aria-label={showEditPassword ? 'Hide password' : 'Show password'}
                                    className="absolute top-1/2 right-2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                                  >
                                    {showEditPassword ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setEditingUserId(null)}
                              className="h-8 rounded-md border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleSaveEdit(account)}
                              className="h-8 rounded-md bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8] disabled:opacity-60 cursor-pointer"
                            >
                              {isBusy ? 'Saving…' : 'Save Changes'}
                            </button>
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      {account.isSuperAdmin ? (
                        <div>
                          <span className="font-semibold text-slate-900">
                            {ROLE_LABELS[account.role]}
                          </span>
                          <p className="text-[10px] text-slate-500">
                            Redirects to {ROLE_REDIRECT_LABELS[account.role]}
                          </p>
                        </div>
                      ) : (
                        <div>
                          <select
                            aria-label={`Role for ${account.username}`}
                            disabled={isBusy || isSelf}
                            value={account.role}
                            onChange={(e) =>
                              void handleQuickRoleChange(account, e.target.value as StaffRole)
                            }
                            className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#2563EB] disabled:bg-slate-100"
                          >
                            <option value="editor">Content Editor</option>
                            <option value="reviewer">Content Reviewer</option>
                            <option value="security">Security &amp; Support</option>
                            <option value="admin">Admin</option>
                          </select>
                          <p className="mt-1 text-[10px] text-slate-500">
                            Redirects to {ROLE_REDIRECT_LABELS[account.role]}
                          </p>
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                          account.active
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            : 'border-rose-200 bg-rose-50 text-rose-700'
                        }`}
                      >
                        {account.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>

                    <td className="px-3 py-3 font-mono text-[11px] tabular-nums text-slate-500">
                      {account.lastLoginAt
                        ? account.lastLoginAt.slice(0, 16).replace('T', ' ')
                        : 'Never'}
                    </td>

                    <td className="px-4 py-3 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        {!account.envManaged && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditRow(account)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Edit3 className="h-3 w-3" />
                            Edit / Password
                          </button>
                        )}

                        {!isProtected && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(account)}
                            className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            {account.active ? (
                              <>
                                <UserX className="h-3 w-3 text-amber-600" />
                                Disable
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3 w-3 text-emerald-600" />
                                Enable
                              </>
                            )}
                          </button>
                        )}

                        {!isProtected &&
                          (confirmDeleteId === account.id ? (
                            <div className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2 py-1">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleDeleteUser(account)}
                                className="text-[11px] font-bold text-rose-700 hover:underline cursor-pointer"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteId(account.id)}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Delete
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
