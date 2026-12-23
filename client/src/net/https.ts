/**
 * The session cookie travels only over https, so whoever typed the address without it could look at the site but never log
 * in. They are sent to the same address with https, invite and all, before the app starts. This is the first import of
 * main.tsx; the page allows no inline script, and in the worker it would cost a request for every static file.
 */

/** localhost, names without a dot and private networks: there is no certificate there. */
const AT_HOME = /^(localhost|[^.:[]+|.+\.(localhost|local)|127\.[\d.]+|10\.[\d.]+|192\.168\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+|169\.254\.[\d.]+|\[(::1|f[cd][\da-f]{2}:.*|fe[89ab][\da-f]:.*)\])$/i;

/** Where to go instead, or null to stay. */
export const secureAddress = ({ protocol, hostname, href }: Pick<Location, 'protocol' | 'hostname' | 'href'>): string | null =>
  (protocol === 'http:' && !AT_HOME.test(hostname) ? href.replace(/^http:/, 'https:') : null);

const better = typeof location === 'undefined' ? null : secureAddress(location);
/** We are on our way; nothing needs to start here any more. */
export const leaving = better !== null;
if (better) location.replace(better);
