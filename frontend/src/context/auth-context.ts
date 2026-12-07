import { createContext } from 'react';
import type { Session, User } from '@supabase/supabase-js';

export type UserRole = 'public_user' | 'volunteer' | 'organization' | 'admin';

export interface AuthResult {
  error: string | null;
}

export interface AuthContextValue {
  user: User | null;
  session: Session | null;
  role: UserRole;
  loading: boolean;
  isConfigured: boolean;
  isVolunteerOrAbove: boolean;
  isPasswordRecovery: boolean;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    role: Exclude<UserRole, 'admin'>,
  ) => Promise<AuthResult>;
  signOut: () => Promise<AuthResult>;
  resetPasswordForEmail: (email: string) => Promise<AuthResult>;
  updatePassword: (newPassword: string) => Promise<AuthResult>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);
