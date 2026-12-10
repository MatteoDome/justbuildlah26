"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

export const BYOK_STORAGE_KEY = "personapulse_gemini_api_key";

interface AuthContextValue {
  byokKey: string;
  setByokKey: (next: string) => void;
  hasServerKey: boolean;
  isLoading: boolean;
  refreshStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  byokKey: "",
  setByokKey: () => undefined,
  hasServerKey: false,
  isLoading: true,
  refreshStatus: async () => undefined,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [byokKey, setByokKeyState] = useState("");
  const [hasServerKey, setHasServerKey] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    try {
      const stored = window.sessionStorage.getItem(BYOK_STORAGE_KEY);
      if (stored) {
        setByokKeyState(stored);
      }
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const setByokKey = useCallback((next: string) => {
    const trimmed = next.trim();
    setByokKeyState(trimmed);
    try {
      if (trimmed) {
        window.sessionStorage.setItem(BYOK_STORAGE_KEY, trimmed);
      } else {
        window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures.
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { hasServerKey?: boolean };
        setHasServerKey(Boolean(data.hasServerKey));
      }
    } catch {
      // Ignore transient status fetch errors.
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  return (
    <AuthContext.Provider
      value={{
        byokKey,
        setByokKey,
        hasServerKey,
        isLoading,
        refreshStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
