import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { AuthContext, type AuthResult, type UserRole } from './auth-context';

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
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, []);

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
    ): Promise<AuthResult> => {
      if (!supabase) {
        return {
          error:
            'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            role: selectedRole,
          },
        },
      });
      return { error: error ? error.message : null };
    };

    const signOut = async (): Promise<AuthResult> => {
      if (!supabase) return { error: null };
      const { error } = await supabase.auth.signOut();
      return { error: error ? error.message : null };
    };

    return {
      user,
      session,
      role,
      loading,
      isConfigured: isSupabaseConfigured,
      isVolunteerOrAbove,
      signIn,
      signUp,
      signOut,
    };
  }, [user, session, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
