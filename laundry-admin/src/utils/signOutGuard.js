/**
 * Work a page has to finish while there is still a session, before the account menu's Logout ends it: the billing
 * page puts its bill on hold. One page is open at a time, so there is one guard.
 */
let guard = null;

/** fn: async () => false to stay signed in. Returns the function that takes it off again. */
export const onBeforeSignOut = (fn) => {
  guard = fn;
  return () => { if (guard === fn) guard = null; };
};

/** May the session end now? */
export const beforeSignOut = async () => (guard ? (await guard()) !== false : true);
