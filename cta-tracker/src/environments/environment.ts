export const environment = {
  production: false,
  // Bus and train arrivals, routes and stops: the Worker in workers/api-proxy/ (Bus Tracker v3,
  // Train Tracker, no caching).
  ctaBaseURL: 'https://cta-api-proxy.danve4.workers.dev',
  // CTA alerts send no CORS headers, so they come through a Cloudflare Worker (workers/alerts-proxy/).
  // Run `npm run dev` there and use 'http://localhost:8787' to try Worker changes locally.
  alertsBaseURL: 'https://cta-alerts-proxy.danve4.workers.dev'
};
