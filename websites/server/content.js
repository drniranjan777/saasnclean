import fs from 'node:fs';
import path from 'node:path';

/**
 * The pages from the backend. A copy is used for a few seconds, so many visitors ask the backend once; when the backend
 * can't be reached, the last copy (also kept on disk) still answers.
 */
const FRESH_MS = 10000;

export const createContent = ({ api, store, fetchImpl = fetch, now = Date.now }) => {
  const kept = new Map(); // address → { at, data }
  try { for (const [k, data] of Object.entries(JSON.parse(fs.readFileSync(store, 'utf8')))) kept.set(k, { at: 0, data }); } catch { /* first start */ }
  const asking = new Map();
  let saving = null;
  const save = () => {
    if (saving || !store) return;
    saving = setTimeout(() => {
      saving = null;
      try {
        fs.mkdirSync(path.dirname(store), { recursive: true });
        fs.writeFileSync(`${store}.new`, JSON.stringify(Object.fromEntries([...kept].map(([k, v]) => [k, v.data]))));
        fs.renameSync(`${store}.new`, store);
      } catch (e) { console.error(`[website] the copy of the pages was not saved: ${e.message}`); }
    }, 2000);
    saving.unref?.();
  };

  const ask = async (url) => {
    const res = await fetchImpl(`${api}/api/v1/website${url}`, { signal: AbortSignal.timeout(8000) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.message || `The backend answered ${res.status}`), { status: res.status });
    return body.data;
  };
  const read = async (url) => {
    const old = kept.get(url);
    if (old && now() - old.at < FRESH_MS) return old.data;
    if (!asking.has(url)) {
      asking.set(url, ask(url).then((data) => {
        if (JSON.stringify(data) !== JSON.stringify(old?.data)) save();
        kept.set(url, { at: now(), data });
        return data;
      }).finally(() => asking.delete(url)));
    }
    try { return await asking.get(url); } catch (e) {
      if (e.status === 404 && url !== '/site') { kept.delete(url); return null; }
      if (!old) throw e;
      old.at = now() - FRESH_MS / 2; // don't ask a server in trouble for every visitor
      return old.data;
    }
  };
  return {
    site: () => read('/site'),
    page: (at) => read(`/page?path=${encodeURIComponent(at)}`),
    preview: (token) => ask(`/page?preview=${encodeURIComponent(token)}`),
  };
};
