/** The backend through this website's own address (server.js) */
export const api = async (path, { method = 'GET', body } = {}) => {
  let res;
  try {
    res = await fetch(`/api/v1/website${path}`, { method, credentials: 'same-origin', ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
  } catch { throw Object.assign(new Error('No connection. Please check your internet and try again.'), { status: 0 }); }
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(answer.message || 'Something went wrong. Please try again.'), { status: res.status });
  return answer.data;
};

// Only a hint to skip the log-in form; the server decides who is signed in
const KEY = 'nclean-signed-in';
export const signedIn = { get: () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }, set: (on) => { try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* private window */ } } };
