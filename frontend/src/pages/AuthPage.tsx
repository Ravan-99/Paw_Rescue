import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowRight, CheckCircle2, Eye, EyeOff, KeyRound, LogIn, LogOut, ShieldCheck, Trash2 } from 'lucide-react';
import { PillButton } from '../components/ui';
import { getRoleHomePath } from '../lib/navigation';
import { useAuth } from '../context/useAuth';
import type { UserRole } from '../context/auth-context';
import { deleteAccount, registerVolunteer } from '../lib/api';

type AuthMode = 'signin' | 'signup' | 'forgot' | 'reset';

export function AuthPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const {
    user,
    session,
    role,
    isConfigured,
    isPasswordRecovery,
    signIn,
    signUp,
    signOut,
    resetPasswordForEmail,
    updatePassword,
  } = useAuth();

  const modeParam = searchParams.get('mode');
  const initialMode: AuthMode =
    modeParam === 'signup'
      ? 'signup'
      : modeParam === 'forgot'
        ? 'forgot'
        : modeParam === 'reset'
          ? 'reset'
          : 'signin';
  const initialRoleParam = searchParams.get('role');
  const initialRole: Exclude<UserRole, 'admin'> =
    initialRoleParam === 'volunteer' || initialRoleParam === 'organization'
      ? initialRoleParam
      : 'public_user';

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [orgName, setOrgName] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [selectedRole, setSelectedRole] =
    useState<Exclude<UserRole, 'admin'>>(initialRole);
  const [submitting, setSubmitting] = useState(false);
  const [justAuthenticated, setJustAuthenticated] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fromPath = (location.state as { from?: string } | null)?.from;
  const targetDashboard = getRoleHomePath(role, user);

  const activeMode: AuthMode = isPasswordRecovery ? 'reset' : mode;

  useEffect(() => {
    if (!justAuthenticated || !user || activeMode === 'reset') return;
    const destination =
      fromPath && fromPath !== '/auth' ? fromPath : targetDashboard;
    navigate(destination, { replace: true });
  }, [justAuthenticated, user, activeMode, fromPath, targetDashboard, navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isConfigured) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    if (activeMode === 'forgot') {
      const { error } = await resetPasswordForEmail(email.trim());
      if (error) {
        setErrorMsg(error);
      } else {
        setSuccessMsg(t('auth.resetEmailSent'));
      }
      setSubmitting(false);
      return;
    }

    if (activeMode === 'reset') {
      if (password !== confirmPassword) {
        setErrorMsg(t('auth.passwordMismatch'));
        setSubmitting(false);
        return;
      }
      const { error } = await updatePassword(password);
      if (error) {
        setErrorMsg(error);
      } else {
        setSuccessMsg(t('auth.passwordUpdated'));
        setPassword('');
        setConfirmPassword('');
        setMode('signin');
      }
      setSubmitting(false);
      return;
    }

    if (activeMode === 'signin') {
      const { error } = await signIn(email.trim(), password);
      if (error) {
        setErrorMsg(error);
      } else {
        setSuccessMsg(t('auth.authSuccessSignIn'));
        setJustAuthenticated(true);
      }
    } else {
      const { error, accessToken } = await signUp(
        email.trim(),
        password,
        fullName.trim(),
        selectedRole,
        {
          phone: phone.trim() || undefined,
          area: area.trim() || undefined,
          organization_name:
            selectedRole === 'organization'
              ? orgName.trim() || undefined
              : undefined,
          proof_note: proofNote.trim() || undefined,
        },
      );
      if (error) {
        setErrorMsg(error);
      } else {
        const token = accessToken ?? session?.access_token;
        if (
          (selectedRole === 'volunteer' || selectedRole === 'organization') &&
          token
        ) {
          try {
            await registerVolunteer(token, {
              role: selectedRole,
              full_name: fullName.trim(),
              phone: phone.trim() || undefined,
              area: area.trim() || undefined,
              organization_name:
                selectedRole === 'organization'
                  ? orgName.trim() || undefined
                  : undefined,
              proof_note: proofNote.trim() || undefined,
              language: i18n.language.startsWith('bn') ? 'bn' : 'en',
            });
          } catch {
            // Volunteer profile will be synced automatically upon sign-in
          }
        }
        setSuccessMsg(t('auth.authSuccessSignUp'));
        setJustAuthenticated(true);
      }
    }

    setSubmitting(false);
  };

  if (user && activeMode !== 'reset') {
    const displayName =
      (user.user_metadata?.full_name as string | undefined) ||
      user.email ||
      'PawRescue';
    const initials = displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'PR';

    return (
      <div className="mx-auto max-w-md px-4 py-8 sm:py-12">
        <section
          className="rounded-3xl bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm"
          aria-labelledby="auth-heading"
        >
          {/* Identity header */}
          <div className="flex items-start gap-3.5">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#FFD60A] text-[#0F0F0F] font-extrabold text-base shrink-0">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <h1
                id="auth-heading"
                className="text-xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
              >
                {t('auth.signedInTitle')}
              </h1>
              <p className="mt-0.5 text-sm text-[#5C5C5C] dark:text-[#A3A3A3] truncate">
                {user.email ?? ''}
              </p>
              <span className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFD60A]/20 border border-[#FFD60A]/50 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
                <ShieldCheck size={12} aria-hidden="true" />
                <span>{t(`auth.roles.${role}`)}</span>
              </span>
            </div>
          </div>

          {/* Feedback banners above actions */}
          {successMsg && (
            <div className="notice-box info mt-5" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          {errorMsg && (
            <div className="notice-box error mt-5" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Primary + secondary actions with clear hierarchy */}
          <div className="mt-6 flex flex-col gap-3">
            <Link
              to={fromPath && fromPath !== '/auth' ? fromPath : targetDashboard}
              className="block"
            >
              <PillButton variant="yellow" fullWidth>
                <span>{t('auth.continueToDashboard')}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </PillButton>
            </Link>

            <PillButton
              variant="white"
              fullWidth
              onClick={async () => {
                setErrorMsg(null);
                const { error } = await signOut();
                if (error) {
                  setErrorMsg(t('auth.signOutFailed'));
                }
              }}
            >
              <LogOut size={17} aria-hidden="true" />
              <span>{t('auth.signOutButton')}</span>
            </PillButton>
          </div>

          {/* Contained Danger Zone */}
          <div className="mt-7 rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50/50 dark:bg-red-950/20 p-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#DC2626] dark:text-[#F87171]">
              {t('auth.deleteAccountTitle')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#5C5C5C] dark:text-[#A3A3A3]">
              {t('auth.deleteAccountDesc')}
            </p>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setConfirmDelete(true);
                }}
                className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-red-300 dark:border-red-800 bg-white dark:bg-[#1C1C1C] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>{t('auth.deleteAccountButton')}</span>
              </button>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={async () => {
                    if (!session?.access_token) return;
                    setDeleting(true);
                    setErrorMsg(null);
                    try {
                      await deleteAccount(session.access_token);
                      await signOut();
                      navigate('/home', { replace: true });
                    } catch {
                      setErrorMsg(t('auth.deleteAccountFailed'));
                    } finally {
                      setDeleting(false);
                    }
                  }}
                  className="w-full py-2.5 px-4 rounded-full bg-[#DC2626] text-white text-xs font-bold hover:bg-[#B91C1C] disabled:opacity-60 cursor-pointer"
                >
                  {deleting
                    ? t('auth.deletingAccount')
                    : t('auth.deleteAccountConfirm')}
                </button>
                <PillButton
                  type="button"
                  variant="white"
                  fullWidth
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                >
                  {t('auth.deleteAccountCancel')}
                </PillButton>
              </div>
            )}
          </div>
        </section>
      </div>
    );
  }

  const headingText =
    activeMode === 'signup'
      ? t('auth.signUpTitle')
      : activeMode === 'forgot'
        ? t('auth.forgotTitle')
        : activeMode === 'reset'
          ? t('auth.resetTitle')
          : t('auth.signInTitle');

  const subtitleText =
    activeMode === 'forgot'
      ? t('auth.forgotSubtitle')
      : activeMode === 'reset'
        ? t('auth.resetSubtitle')
        : t('auth.subtitle');

  return (
    <div className="mx-auto max-w-md py-6">
      <section
        className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm"
        aria-labelledby="auth-heading"
      >
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#FFD60A] text-[#0F0F0F] mb-4">
          {activeMode === 'forgot' || activeMode === 'reset' ? (
            <KeyRound size={22} aria-hidden="true" />
          ) : (
            <LogIn size={22} aria-hidden="true" />
          )}
        </div>

        <h1
          id="auth-heading"
          className="text-2xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
        >
          {headingText}
        </h1>
        <p className="mt-1.5 text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
          {subtitleText}
        </p>

        {!isConfigured && (
          <div className="notice-box mt-4" role="status">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{t('auth.envMissingNotice')}</span>
          </div>
        )}

        {errorMsg && (
          <div className="notice-box error mt-4" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="notice-box info mt-4" role="status">
            <CheckCircle2 size={18} aria-hidden="true" />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          {activeMode === 'signup' && (
            <>
              <div className="form-group">
                <label htmlFor="auth-full-name">{t('auth.fullNameLabel')}</label>
                <input
                  id="auth-full-name"
                  type="text"
                  className="form-input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder={t('auth.fullNamePlaceholder')}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="auth-role">{t('auth.roleLabel')}</label>
                <select
                  id="auth-role"
                  className="form-select"
                  value={selectedRole}
                  onChange={(e) =>
                    setSelectedRole(
                      e.target.value as Exclude<UserRole, 'admin'>,
                    )
                  }
                >
                  <option value="public_user">{t('auth.roles.public_user')}</option>
                  <option value="volunteer">{t('auth.roles.volunteer')}</option>
                  <option value="organization">
                    {t('auth.roles.organization')}
                  </option>
                </select>
              </div>

              {(selectedRole === 'volunteer' ||
                selectedRole === 'organization') && (
                <>
                  <div className="form-group">
                    <label htmlFor="auth-phone">{t('auth.phoneLabel')}</label>
                    <input
                      id="auth-phone"
                      type="tel"
                      className="form-input"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder={t('auth.phonePlaceholder')}
                    />
                  </div>

                  <div className="form-group">
                    <label htmlFor="auth-area">{t('auth.areaLabel')}</label>
                    <input
                      id="auth-area"
                      type="text"
                      className="form-input"
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                      placeholder={t('auth.areaPlaceholder')}
                    />
                  </div>

                  {selectedRole === 'organization' && (
                    <div className="form-group">
                      <label htmlFor="auth-org">{t('auth.orgNameLabel')}</label>
                      <input
                        id="auth-org"
                        type="text"
                        className="form-input"
                        value={orgName}
                        onChange={(e) => setOrgName(e.target.value)}
                        placeholder={t('auth.orgNamePlaceholder')}
                      />
                    </div>
                  )}

                  <div className="form-group">
                    <label htmlFor="auth-proof">{t('auth.proofNoteLabel')}</label>
                    <input
                      id="auth-proof"
                      type="text"
                      className="form-input"
                      value={proofNote}
                      onChange={(e) => setProofNote(e.target.value)}
                      placeholder={t('auth.proofNotePlaceholder')}
                    />
                  </div>
                </>
              )}
            </>
          )}

          {activeMode !== 'reset' && (
            <div className="form-group">
              <label htmlFor="auth-email">{t('auth.emailLabel')}</label>
              <input
                id="auth-email"
                type="email"
                className="form-input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('auth.emailPlaceholder')}
                autoComplete="email"
                required
              />
            </div>
          )}

          {(activeMode === 'signin' || activeMode === 'signup') && (
            <div className="form-group">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password">{t('auth.passwordLabel')}</label>
                {activeMode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setErrorMsg(null);
                      setSuccessMsg(null);
                      setMode('forgot');
                    }}
                    className="text-xs font-semibold text-[#5C5C5C] dark:text-[#A3A3A3] hover:text-[#0F0F0F] dark:hover:text-white hover:underline"
                  >
                    {t('auth.forgotPasswordLink')}
                  </button>
                )}
              </div>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  className="form-input pr-11"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('auth.passwordPlaceholder')}
                  autoComplete={
                    activeMode === 'signin' ? 'current-password' : 'new-password'
                  }
                  minLength={6}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? t('auth.hidePassword') : t('auth.showPassword')
                  }
                  aria-pressed={showPassword}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-8 h-8 rounded-full text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff size={17} aria-hidden="true" />
                  ) : (
                    <Eye size={17} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          )}

          {activeMode === 'reset' && (
            <>
              <div className="form-group">
                <label htmlFor="auth-new-password">
                  {t('auth.newPasswordLabel')}
                </label>
                <div className="relative">
                  <input
                    id="auth-new-password"
                    type={showPassword ? 'text' : 'password'}
                    className="form-input pr-11"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    autoComplete="new-password"
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={
                      showPassword
                        ? t('auth.hidePassword')
                        : t('auth.showPassword')
                    }
                    aria-pressed={showPassword}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-8 h-8 rounded-full text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
              <div className="form-group">
                <label htmlFor="auth-confirm-password">
                  {t('auth.confirmPasswordLabel')}
                </label>
                <div className="relative">
                  <input
                    id="auth-confirm-password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    className="form-input pr-11"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder={t('auth.passwordPlaceholder')}
                    autoComplete="new-password"
                    minLength={6}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword
                        ? t('auth.hidePassword')
                        : t('auth.showPassword')
                    }
                    aria-pressed={showConfirmPassword}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-8 h-8 rounded-full text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white cursor-pointer"
                  >
                    {showConfirmPassword ? (
                      <EyeOff size={17} aria-hidden="true" />
                    ) : (
                      <Eye size={17} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="flex flex-col gap-2.5 pt-2">
            <PillButton
              type="submit"
              variant="yellow"
              fullWidth
              disabled={!isConfigured || submitting}
            >
              <LogIn size={18} aria-hidden="true" />
              <span>
                {submitting
                  ? t('auth.submitting')
                  : activeMode === 'signin'
                    ? t('auth.signInButton')
                    : activeMode === 'signup'
                      ? t('auth.signUpButton')
                      : activeMode === 'forgot'
                        ? t('auth.sendResetLinkButton')
                        : t('auth.updatePasswordButton')}
              </span>
            </PillButton>

            <PillButton
              type="button"
              variant="white"
              fullWidth
              onClick={() => {
                setErrorMsg(null);
                setSuccessMsg(null);
                setMode((prev) => (prev === 'signin' ? 'signup' : 'signin'));
              }}
            >
              {activeMode === 'signin'
                ? t('auth.switchToSignUp')
                : t('auth.switchToSignIn')}
            </PillButton>
          </div>
        </form>
      </section>
    </div>
  );
}
