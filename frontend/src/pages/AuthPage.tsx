import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, LogIn, LogOut } from 'lucide-react';
import { useAuth } from '../context/useAuth';
import type { UserRole } from '../context/auth-context';

export function AuthPage() {
  const { t } = useTranslation();
  const { user, role, isConfigured, signIn, signUp, signOut } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [selectedRole, setSelectedRole] =
    useState<Exclude<UserRole, 'admin'>>('public_user');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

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
        setSuccessMsg(t('auth.authSuccessSignUp'));
      }
    }

    setSubmitting(false);
  };

  if (user) {
    return (
      <section className="card form-card" aria-labelledby="auth-heading">
        <h1 id="auth-heading">{t('auth.signedInTitle')}</h1>
        <p>{t('auth.signedInEmail', { email: user.email ?? '' })}</p>
        <p style={{ marginTop: '0.5rem' }}>
          <span className="pill-badge">
            {t('auth.roleBadge', { role: t(`auth.roles.${role}`) })}
          </span>
        </p>

        <div className="cta-row" style={{ marginTop: '1.25rem' }}>
          <button
            type="button"
            className="btn btn-primary"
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
          </button>
        </div>
        {errorMsg && (
          <div className="notice-box" role="alert" style={{ marginTop: '1rem' }}>
            <AlertCircle size={20} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="card form-card" aria-labelledby="auth-heading">
      <h1 id="auth-heading">
        {mode === 'signin' ? t('auth.signInTitle') : t('auth.signUpTitle')}
      </h1>
      <p>{t('auth.subtitle')}</p>

      {!isConfigured && (
        <div className="notice-box" role="status">
          <AlertCircle size={20} aria-hidden="true" />
          <span>{t('auth.envMissingNotice')}</span>
        </div>
      )}

      {errorMsg && (
        <div className="notice-box error" role="alert">
          <AlertCircle size={20} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="notice-box info" role="status">
          <CheckCircle2 size={20} aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} style={{ marginTop: '1rem' }}>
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

        <div className="cta-row">
          <button
            type="submit"
            className="btn btn-primary"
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
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setErrorMsg(null);
              setSuccessMsg(null);
              setMode((prev) => (prev === 'signin' ? 'signup' : 'signin'));
            }}
          >
            {mode === 'signin'
              ? t('auth.switchToSignUp')
              : t('auth.switchToSignIn')}
          </button>
        </div>
      </form>
    </section>
  );
}
