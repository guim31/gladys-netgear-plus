// -----------------------------------------------------------------------------
// The errors of the switch client, sorted into a few kinds the rest of the
// code (and the user) can act on. A message never carries the password, its
// hash or a session token.
// -----------------------------------------------------------------------------

export const ERROR_KINDS = Object.freeze({
  // Nothing answers at this address (refused, timeout, no route).
  UNREACHABLE: 'unreachable',
  // The switch refused the password.
  AUTH: 'auth',
  // The switch refuses a new session: too many open (a browser logged in).
  SESSIONS: 'sessions',
  // A web server answers, but not one of the two supported firmware families.
  UNSUPPORTED: 'unsupported',
  // A setting a command must send back was not found on the page: not sent.
  SETTING_UNREAD: 'setting_unread',
  // The switch refused a command (PoE), or answered something unexpected.
  PROTOCOL: 'protocol',
});

export class NetgearError extends Error {
  /**
   * @param {string} kind one of ERROR_KINDS
   * @param {string} message safe to log: never a password or a token
   * @param {object} [details] { status }
   */
  constructor(kind, message, { status = null } = {}) {
    super(message);
    this.name = 'NetgearError';
    this.kind = kind;
    this.status = status;
  }
}

// Node error codes of a peer that does not answer (or no longer does).
const UNREACHABLE_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EHOSTDOWN',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EPIPE',
  'ECONNABORTED',
  'HPE_INVALID_CONSTANT',
]);

/** A network error of node:http, as a NetgearError. */
export function fromNetworkError(err) {
  if (err instanceof NetgearError) {
    return err;
  }
  const code = err?.code ?? '';
  if (UNREACHABLE_CODES.has(code) || err?.name === 'TimeoutError') {
    return new NetgearError(ERROR_KINDS.UNREACHABLE, code || 'timeout');
  }
  return new NetgearError(ERROR_KINDS.UNREACHABLE, code || err?.message || 'network error');
}
