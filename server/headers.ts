export const NEAR_ORIGINS = ['https://1click.chaindefuser.com', 'https://rpc.fastnear.com', 'https://free.rpc.fastnear.com', 'https://rpc.mainnet.near.org'];

const COMMON = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), clipboard-write=(self), web-share=(self)',
};
const LOCKED = "base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TRUSTED = "require-trusted-types-for 'script'; trusted-types app";

/** The rules for one file. Only the real app may talk to NEAR; the public pages and the demo talk to nobody. */
export function headersFor(path: string): Record<string, string> {
  if (path.startsWith('/assets/signer.worker')) return { ...COMMON, 'content-security-policy': `default-src 'none'; script-src 'self'; ${TRUSTED}` };
  const connect = path.startsWith('/app/') ? ["'self'", ...NEAR_ORIGINS].join(' ') : "'none'";
  return {
    ...COMMON,
    'content-security-policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src ${connect}; worker-src 'self'; manifest-src 'self'; ${LOCKED}; ${TRUSTED}`,
  };
}

export const cacheFor = (path: string): string => (path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
