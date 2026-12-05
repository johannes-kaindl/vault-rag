// vendored from code-kit@0.106.1, src/ts/pure/mcp-auth.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Source of random bytes: fills the whole array it is given. The default of {@link generateToken} is `crypto.getRandomValues`; a caller
 *  injects its own (a fixed one in a test, a host-specific one where no global `crypto` exists). */
export type FillRandomBytes = (bytes: Uint8Array) => void;

const TOKEN_BYTES = 16;

/** A 128-bit random token as 32 lowercase hex characters, for the bearer token of a local MCP server.
 *
 *  Throws instead of degrading: there is no `Math.random` fallback, and a source that leaves the buffer untouched (all zero) is refused,
 *  because a token nobody drew is worse than no token. An error from the source comes through unchanged.
 *
 *  Origin: vault-rag `src/mcp/auth.ts`. Differs from the source in one thing, the injectable source (the kit passes capabilities in,
 *  like `newId` in `endpoint_config`); without an argument it does what the source did. */
export function generateToken(fill?: FillRandomBytes): string {
  const bytes = new Uint8Array(TOKEN_BYTES);
  if (fill !== undefined) {
    fill(bytes);
  } else if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    throw new Error("generateToken: no random source (crypto.getRandomValues is missing and none was passed)");
  }
  if (bytes.every((b) => b === 0)) {
    throw new Error("generateToken: the random source left the buffer empty");
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Whether a request carries the right bearer token: `authHeader` must be exactly `Bearer <token>` (that case, one space).
 *
 *  - **An empty `token` means rejected**, not "auth off". vault-rag treated an empty token as "every request allowed"; for a server
 *    that hands out a vault (Shiro), a missing setting must not open the door. A caller that wants no auth does not call this.
 *  - A `token` or header that is not a string (plain JS, a missing setting, a repeated header read as an array) is rejected, not thrown on.
 *  - Constant time: the comparison walks the longer of the two strings and folds the length difference in, so neither the position of the
 *    first wrong character nor the length of the token shows in the run time. (No `node:crypto`: this module stays free of builtins.)
 *
 *  Origin: vault-rag `src/mcp/auth.ts`; differs from the source in the empty token and in the length, which the source compared first and
 *  returned early on. */
export function isAuthorized(authHeader: string | undefined, token: string): boolean {
  if (typeof token !== "string" || token === "") return false;
  if (typeof authHeader !== "string") return false;
  const expected = `Bearer ${token}`;
  let diff = authHeader.length ^ expected.length;
  const n = Math.max(authHeader.length, expected.length);
  for (let i = 0; i < n; i++) {
    // past the end `charCodeAt` gives NaN, which a bitwise operator reads as 0: the shorter string is padded with NUL, and a header that
    // is the token plus NULs is told apart by the length XOR above, nothing else
    diff |= authHeader.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  return diff === 0;
}
