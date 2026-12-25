export const environment = {
  production: true,
  // Bus and train arrivals, routes and stops: the Worker in workers/api-proxy/ (Bus Tracker v3,
  // Train Tracker, no caching).
  ctaBaseURL: 'https://cta-api-proxy.danve4.workers.dev',
  // CTA alerts send no CORS headers, so they come through a Cloudflare Worker (workers/alerts-proxy/).
  alertsBaseURL: 'https://cta-alerts-proxy.danve4.workers.dev'
};
