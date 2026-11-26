import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import {
  Navigate,
  useLocation
} from 'react-router-dom';

import { LoaderCircle, ShieldCheck } from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || '/api';

interface AuthenticatedUser {
  id: string;
  username: string;
  displayName: string;
}

interface AuthResponse {
  success: boolean;
  user?: AuthenticatedUser;
  message?: string;
}

interface RequireAuthProps {
  children: ReactNode;
}

export default function RequireAuth({
  children
}: RequireAuthProps) {
  const location = useLocation();

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function verifySession() {
      setLoading(true);
      setError('');

      try {
        const response = await fetch(`${API_URL}/auth/me`, {
          method: 'GET',
          credentials: 'include',
          headers: {
            Accept: 'application/json'
          }
        });

        const data: AuthResponse = await response.json();

        if (!response.ok || !data.success || !data.user) {
          if (response.status === 401) {
            if (active) {
              setUser(null);
              setLoading(false);
            }

            return;
          }

          throw new Error(
            data.message || 'Unable to verify your session.'
          );
        }

        if (active) {
          setUser(data.user);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to verify your session.'
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    verifySession();

    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <main className="av-auth-check">
        <div className="av-auth-check-card">
          <LoaderCircle className="av-spinner" size={32} />

          <h2>Securing your session</h2>

          <p>
            Please wait while Avenza verifies your account.
          </p>
        </div>
      </main>
    );
  }

  if (error) {
    return (
      <main className="av-auth-check">
        <div className="av-auth-check-card">
          <ShieldCheck size={32} />

          <h2>Unable to verify your session</h2>

          <p>{error}</p>

          <button
            className="av-primary"
            onClick={() => window.location.reload()}
          >
            Try again
          </button>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: location }}
      />
    );
  }

  return <>{children}</>;
}