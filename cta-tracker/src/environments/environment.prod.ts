export const environment = {
  production: true,
  baseURL: 'https://cta.danielvega.dev',
  // Bus and train arrivals, routes and stops: the Worker in workers/api-proxy/ (Bus Tracker v3,
  // Train Tracker, no caching). baseURL is left for favorites, which still live on App Engine.
  ctaBaseURL: 'https://cta-api-proxy.danve4.workers.dev',
  // CTA alerts send no CORS headers, so they come through a Cloudflare Worker (workers/alerts-proxy/).
  alertsBaseURL: 'https://cta-alerts-proxy.danve4.workers.dev'
};
