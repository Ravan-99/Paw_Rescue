import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { registerVolunteer } from '../lib/api';
import { isPendingVolunteerUser } from '../lib/navigation';
import {
  AuthContext,
  type AuthResult,
  type SignUpExtraData,
  type UserRole,
} from './auth-context';

function extractRole(user: User | null): UserRole {
  // Never trust user-editable user_metadata for authorization roles; only read app_metadata.
  const rawRole = user?.app_metadata?.role ?? 'public_user';
  if (
    rawRole === 'volunteer' ||
    rawRole === 'organization' ||
    rawRole === 'admin' ||
    rawRole === 'public_user'
  ) {
    return rawRole;
  }
  return 'public_user';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(false);
  const syncedVolunteerIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let isMounted = true;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isMounted) return;
        setSession(data.session ?? null);
        setUser(data.session?.user ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!isMounted) return;
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      if (event === 'PASSWORD_RECOVERY') {
        setIsPasswordRecovery(true);
      } else if (event === 'SIGNED_OUT') {
        setIsPasswordRecovery(false);
      }
      setLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Refresh session when a pending volunteer opens or focuses the app so admin approval unlocks immediately
  const refreshSession = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.refreshSession();
      if (data.session) {
        setSession(data.session);
        setUser(data.session.user);
      }
    } catch {
      // Ignore network/refresh failures when offline
    }
  }, []);

  useEffect(() => {
    if (!user || !session?.access_token) return;
    const roleFromApp = extractRole(user);
    if (roleFromApp !== 'public_user') return;
    const requestedRole = user.user_metadata?.role;
    if (requestedRole !== 'volunteer' && requestedRole !== 'organization') return;
    if (syncedVolunteerIdRef.current === user.id) return;

    syncedVolunteerIdRef.current = user.id;
    void registerVolunteer(session.access_token, {
      role: requestedRole,
      full_name:
        (user.user_metadata?.full_name as string | undefined) ||
        user.email?.split('@')[0] ||
        'Volunteer',
      phone: (user.user_metadata?.phone as string | undefined) || undefined,
      area: (user.user_metadata?.area as string | undefined) || undefined,
      organization_name:
        (user.user_metadata?.organization_name as string | undefined) ||
        undefined,
      proof_note:
        (user.user_metadata?.proof_note as string | undefined) || undefined,
    })
      .then((res) => {
        // If backend reports already verified, refresh JWT immediately to unlock /volunteer
        if (res.profile?.is_verified) {
          void refreshSession();
        }
      })
      .catch(() => {
        syncedVolunteerIdRef.current = null;
      });
  }, [user, session?.access_token, refreshSession]);

  useEffect(() => {
    if (!user || !isPendingVolunteerUser(user, extractRole(user))) return;
    const onFocus = () => {
      void refreshSession();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [user, refreshSession]);

  const value = useMemo(() => {
    const role = extractRole(user);
    const isVolunteerOrAbove =
      role === 'volunteer' || role === 'organization' || role === 'admin';

    const signIn = async (
      email: string,
      password: string,
    ): Promise<AuthResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      return { error: error ? error.message : null };
    };

    const signUp = async (
      email: string,
      password: string,
      fullName: string,
      selectedRole: Exclude<UserRole, 'admin'>,
      extra?: SignUpExtraData,
    ): Promise<AuthResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            role: selectedRole,
            ...(extra?.phone ? { phone: extra.phone } : {}),
            ...(extra?.area ? { area: extra.area } : {}),
            ...(extra?.organization_name
              ? { organization_name: extra.organization_name }
              : {}),
            ...(extra?.proof_note ? { proof_note: extra.proof_note } : {}),
          },
        },
      });
      return {
        error: error ? error.message : null,
        accessToken: data.session?.access_token ?? null,
      };
    };

    const signOut = async (): Promise<AuthResult> => {
      if (!supabase) return { error: null };
      const { error } = await supabase.auth.signOut();
      if (!error) {
        setIsPasswordRecovery(false);
      }
      return { error: error ? error.message : null };
    };

    const resetPasswordForEmail = async (
      email: string,
    ): Promise<AuthResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      const redirectTo = `${window.location.origin}/auth?mode=reset`;
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo,
      });
      return { error: error ? error.message : null };
    };

    const updatePassword = async (
      newPassword: string,
    ): Promise<AuthResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (!error) {
        setIsPasswordRecovery(false);
      }
      return { error: error ? error.message : null };
    };

    return {
      user,
      session,
      role,
      loading,
      isConfigured: isSupabaseConfigured,
      isVolunteerOrAbove,
      isPasswordRecovery,
      signIn,
      signUp,
      signOut,
      resetPasswordForEmail,
      updatePassword,
      refreshSession,
    };
  }, [user, session, loading, isPasswordRecovery, refreshSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
