import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { AuthUser } from "../types/api";
import { LoadingState } from "../components/StatusBanner";

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  authError: string | null;
  refreshUser: () => Promise<void>;
  completeOnboarding: () => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const initializedRef = useRef(false);

  const refreshUser = useCallback(async () => {
    setAuthError(null);
    try {
      const current = await flowpinApi.getCurrentUser();
      setUser(current);
    } catch (err) {
      setUser(null);
      if (err instanceof Error && !err.message.includes("Authentication required")) {
        setAuthError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void refreshUser();
  }, [refreshUser]);

  const completeOnboarding = useCallback(async () => {
    const updated = await flowpinApi.completeOnboarding();
    setUser(updated);
    return updated;
  }, []);

  const logout = useCallback(async () => {
    await flowpinApi.logout().catch(() => {});
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        authError,
        refreshUser,
        completeOnboarding,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}

export function ProtectedRoute({
  children,
  onUnauthenticated,
}: {
  children: ReactNode;
  onUnauthenticated: () => void;
}) {
  const { user, loading } = useAuth();

  useEffect(() => {
    if (!loading && !user) {
      onUnauthenticated();
    }
  }, [loading, user, onUnauthenticated]);

  if (loading) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <LoadingState label="Verifying your session..." />
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return <>{children}</>;
}
