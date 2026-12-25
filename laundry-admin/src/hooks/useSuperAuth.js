import { useState } from 'react';
import { forgetHome, SUPER_TOKEN_KEY, SUPER_USER_KEY } from '../api/superadmin';

/** The Super Admin's sign-in, stored apart from the store admin's (useAuth) */
export function useSuperAuth() {
  const [token, setToken] = useState(localStorage.getItem(SUPER_TOKEN_KEY));
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem(SUPER_USER_KEY) || 'null'); } catch { return null; }
  });

  const login = (tokenValue, userData) => {
    localStorage.setItem(SUPER_TOKEN_KEY, tokenValue);
    localStorage.setItem(SUPER_USER_KEY, JSON.stringify(userData));
    setToken(tokenValue);
    setUser(userData);
  };

  const logout = () => {
    forgetHome();
    localStorage.removeItem(SUPER_TOKEN_KEY);
    localStorage.removeItem(SUPER_USER_KEY);
    setToken(null);
    setUser(null);
  };

  return { token, user, login, logout };
}
