import {
  AlertCircle,
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Scale,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { StaffRole } from '../../types/backend';

export interface CmsAuthenticatedUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  role: StaffRole;
  isSuperAdmin: boolean;
  envManaged?: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  createdBy: string;
}

interface CmsAuthGateProps {
  onAuthenticated: (user: CmsAuthenticatedUser, token: string) => void;
  onExitToMobileApp: () => void;
}

export function CmsAuthGate({ onAuthenticated, onExitToMobileApp }: CmsAuthGateProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [superAdminEnvManaged, setSuperAdminEnvManaged] = useState(false);

  // Login form state
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('Super Admin');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadStatus() {
      try {
        const res = await fetch('/api/cms/auth/status', { cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as {
            initialized?: boolean;
            superAdminEnvManaged?: boolean;
          };
          if (!cancelled) {
            setInitialized(Boolean(data.initialized));
            setSuperAdminEnvManaged(Boolean(data.superAdminEnvManaged));
          }
        }
      } catch {
        // Default safely to standard sign-in view if status check fails
      } finally {
        if (!cancelled) setStatusLoading(false);
      }
    }
    void loadStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanUsername = username.trim();
    if (!cleanUsername || !password) {
      setErrorMessage('Please enter both username and password.');
      return;
    }

    if (!initialized) {
      if (password.length < 8) {
        setErrorMessage('Super Admin password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMessage('Passwords do not match. Please re-enter your password.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const endpoint = initialized ? '/api/cms/auth/login' : '/api/cms/auth/setup';
      const bodyPayload = initialized
        ? { username: cleanUsername, password }
        : {
            username: cleanUsername,
            password,
            displayName: displayName.trim() || 'Super Admin',
            email: email.trim() || undefined,
          };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });

      const data = (await res.json().catch(() => ({}))) as {
        user?: CmsAuthenticatedUser;
        token?: string;
        error?: string;
      };

      if (!res.ok || !data.user || !data.token) {
        setErrorMessage(
          data.error ||
            (initialized
              ? 'Invalid username or password.'
              : 'Could not initialize Super Admin account.')
        );
        return;
      }

      onAuthenticated(data.user, data.token);
    } catch {
      setErrorMessage('Could not reach authentication server. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen w-full flex-col justify-between bg-[#F8FAFC] px-4 py-8 text-[#0F172A]">
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
        {/* Brand Header */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0F172A] text-white shadow-sm">
            <Scale className="h-6 w-6 text-amber-400" />
          </div>
          <p className="mt-4 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#2563EB]">
            The Constitution &amp; Law · Backend CMS
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-950">
            {statusLoading
              ? 'Verifying CMS Access'
              : initialized
                ? 'Staff Authentication Required'
                : 'Initialize Super Admin'}
          </h1>
          <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-600">
            {statusLoading
              ? 'Checking server security configuration…'
              : initialized
                ? 'Sign in with your assigned CMS username and password. You will be directed straight to your role workspace.'
                : 'Set your Super Admin username and password to lock down the Backend CMS. Once created, you can add staff users and assign roles inside the CMS.'}
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          {statusLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-200 border-t-[#2563EB]" />
              <p className="text-xs font-medium text-slate-500">Connecting to secure gateway…</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {!initialized && (
                <div className="flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
                  <div>
                    <p className="font-semibold">One-Time Super Admin Setup</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-blue-800">
                      This setup screen locks permanently after your Super Admin account is created.
                    </p>
                  </div>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {!initialized && (
                <div>
                  <label
                    htmlFor="cms-display-name"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Super Admin Display Name
                  </label>
                  <input
                    id="cms-display-name"
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Super Admin"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="cms-username"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Username
                </label>
                <div className="relative mt-1.5">
                  <UserIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="cms-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={initialized ? 'Enter your CMS username' : 'e.g. superadmin'}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              </div>

              {!initialized && (
                <div>
                  <label htmlFor="cms-email" className="block text-xs font-semibold text-slate-700">
                    Admin Email (Optional)
                  </label>
                  <input
                    id="cms-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@constitutionlaw.org"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="cms-password"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="cms-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={initialized ? 1 : 8}
                    autoComplete={initialized ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={initialized ? 'Enter your password' : 'Minimum 8 characters'}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-10 pl-9 text-sm text-slate-900 outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {!initialized && (
                <div>
                  <label
                    htmlFor="cms-confirm-password"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Confirm Password
                  </label>
                  <input
                    id="cms-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter Super Admin password"
                    className="mt-1.5 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none transition focus:border-[#2563EB] focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#0F172A] px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                <Lock className="h-4 w-4" />
                {submitting
                  ? initialized
                    ? 'Signing in…'
                    : 'Creating Super Admin…'
                  : initialized
                    ? 'Sign In to CMS'
                    : 'Create Super Admin & Enter CMS'}
              </button>

              {initialized && (
                <p className="pt-1 text-center text-[11px] text-slate-500">
                  {superAdminEnvManaged
                    ? 'Super Admin is managed via server secrets. Staff accounts are managed by the Super Admin inside Users & Roles.'
                    : 'Need an account or password reset? Contact your Super Admin.'}
                </p>
              )}
            </form>
          )}
        </div>

        {/* Exit back to reader app */}
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={onExitToMobileApp}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to Reader App
          </button>
        </div>
      </div>

      <p className="text-center font-mono text-[10px] text-slate-400">
        Role-Based Access Control · Admin · Content Editor · Content Reviewer · Security &amp; Support
      </p>
    </div>
  );
}
