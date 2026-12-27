// One definition for every place that serves the site: preview server, Pages worker and _headers.
// Google Analytics loads only after visitor consent; allow its tag and collection endpoints.
// Inline style attributes (meters, layout helpers) are the only inline content, hence style-src 'unsafe-inline'.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'", "script-src 'self' https://www.googletagmanager.com", "style-src 'self' 'unsafe-inline'", "img-src 'self' https://www.google-analytics.com https://*.google-analytics.com", "font-src 'self'",
  "connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'self'",
].join('; ');
export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
});
