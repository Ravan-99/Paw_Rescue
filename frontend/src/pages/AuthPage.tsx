import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowRight, CheckCircle2, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { PillButton } from '../components/ui';
import { getRoleHomePath } from '../lib/navigation';
import { useAuth } from '../context/useAuth';
import type { UserRole } from '../context/auth-context';
import { registerVolunteer } from '../lib/api';

export function AuthPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, session, role, isConfigured, signIn, signUp, signOut } = useAuth();

  const initialMode =
    searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const initialRoleParam = searchParams.get('role');
  const initialRole: Exclude<UserRole, 'admin'> =
    initialRoleParam === 'volunteer' || initialRoleParam === 'organization'
      ? initialRoleParam
      : 'public_user';

  const [mode, setMode] = useState<'signin' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [area, setArea] = useState('');
  const [orgName, setOrgName] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [selectedRole, setSelectedRole] =
    useState<Exclude<UserRole, 'admin'>>(initialRole);
  const [submitting, setSubmitting] = useState(false);
  const [justAuthenticated, setJustAuthenticated] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const fromPath = (location.state as { from?: string } | null)?.from;
  const targetDashboard = getRoleHomePath(role, user);

  useEffect(() => {
    if (!justAuthenticated || !user) return;
    const destination =
      fromPath && fromPath !== '/auth' ? fromPath : targetDashboard;
    navigate(destination, { replace: true });
  }, [justAuthenticated, user, fromPath, targetDashboard, navigate]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isConfigured) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    setSubmitting(true);

    if (mode === 'signin') {
      const { error } = await signIn(email.trim(), password);
      if (error) {
        setErrorMsg(error);
      } else {
        setSuccessMsg(t('auth.authSuccessSignIn'));
        setJustAuthenticated(true);
      }
    } else {
      const { error } = await signUp(
        email.trim(),
        password,
        fullName.trim(),
        selectedRole,
      );
      if (error) {
        setErrorMsg(error);
      } else {
        if (
          (selectedRole === 'volunteer' || selectedRole === 'organization') &&
          session?.access_token
        ) {
          try {
            await registerVolunteer(session.access_token, {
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
            // Volunteer profile can still be completed on /volunteer/pending
          }
        }
        setSuccessMsg(t('auth.authSuccessSignUp'));
        setJustAuthenticated(true);
      }
    }

    setSubmitting(false);
  };

  if (user) {
    return (
      <div className="mx-auto max-w-md py-8">
        <section
          className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm"
          aria-labelledby="auth-heading"
        >
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#FFD60A] text-[#0F0F0F] mb-4">
            <ShieldCheck size={22} aria-hidden="true" />
          </div>

          <h1
            id="auth-heading"
            className="text-2xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
          >
            {t('auth.signedInTitle')}
          </h1>
          <p className="mt-1.5 text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
            {t('auth.signedInEmail', { email: user.email ?? '' })}
          </p>

          <div className="mt-4">
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#FFD60A]/20 border border-[#FFD60A]/50 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
              {t('auth.roleBadge', { role: t(`auth.roles.${role}`) })}
            </span>
          </div>

          <div className="mt-6 space-y-2.5">
            <Link to={fromPath && fromPath !== '/auth' ? fromPath : targetDashboard}>
              <PillButton variant="yellow" fullWidth>
                <span>{t('auth.continueToDashboard')}</span>
                <ArrowRight size={17} aria-hidden="true" />
              </PillButton>
            </Link>

            <PillButton
              variant="black"
              fullWidth
              onClick={async () => {
                setErrorMsg(null);
                const { error } = await signOut();
                if (error) {
                  setErrorMsg(t('auth.signOutFailed'));
                }
              }}
            >
              <LogOut size={18} aria-hidden="true" />
              <span>{t('auth.signOutButton')}</span>
            </PillButton>
          </div>

          {errorMsg && (
            <div className="notice-box error mt-4" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <section
        className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm"
        aria-labelledby="auth-heading"
      >
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#FFD60A] text-[#0F0F0F] mb-4">
          <LogIn size={22} aria-hidden="true" />
        </div>

        <h1
          id="auth-heading"
          className="text-2xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
        >
          {mode === 'signin' ? t('auth.signInTitle') : t('auth.signUpTitle')}
        </h1>
        <p className="mt-1.5 text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
          {t('auth.subtitle')}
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
          {mode === 'signup' && (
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

          <div className="form-group">
            <label htmlFor="auth-password">{t('auth.passwordLabel')}</label>
            <input
              id="auth-password"
              type="password"
              className="form-input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('auth.passwordPlaceholder')}
              autoComplete={
                mode === 'signin' ? 'current-password' : 'new-password'
              }
              minLength={6}
              required
            />
          </div>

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
                  : mode === 'signin'
                    ? t('auth.signInButton')
                    : t('auth.signUpButton')}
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
              {mode === 'signin'
                ? t('auth.switchToSignUp')
                : t('auth.switchToSignIn')}
            </PillButton>
          </div>
        </form>
      </section>
    </div>
  );
}
