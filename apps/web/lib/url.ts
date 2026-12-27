/**
 * Writes the state of a screen into the address. Goes past Next's own replaceState, which treats every call
 * as a navigation and drops the one a person has just started, so a tap on a tab would do nothing.
 */
export function writeUrl(u: URL) {
  if (u.href === location.href) return;
  History.prototype.replaceState.call(history, history.state, "", u);
}
