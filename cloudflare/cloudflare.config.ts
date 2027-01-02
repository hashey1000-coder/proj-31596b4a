// Publishes the finished files to Cloudflare. The site uses a route, so its DNS records are not touched.
export default {
  worker: {
    name: 'aewaittimes-uk',
    triggers: [{ type: 'fetch', pattern: 'aewaittimes.uk/*', zone: 'aewaittimes.uk' }],
    workersDev: false,
    compatibilityDate: '2026-12-01',
    assets: { notFoundHandling: '404-page', htmlHandling: 'auto-trailing-slash' },
  },
}
