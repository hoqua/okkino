//@ts-check

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { withNx } = require('@nx/next/plugins/with-nx')

// This file sets a custom webpack configuration to use your Next.js app
// with Sentry.
// https://nextjs.org/docs/api-reference/next.config.js/introduction

const { withSentryConfig } = require('@sentry/nextjs/config')

/**
 * Build-time options of the Sentry SDK. Source maps are neither generated nor uploaded and no
 * release is created during the build (the same as before the SDK upgrade, where both webpack
 * plugins were disabled).
 * @type {import('@sentry/nextjs/config').SentryBuildOptions}
 */
const sentryBuildOptions = {
  org: 'okkino',
  project: 'okkino-web',

  // Only needed if source map upload is ever turned on (scopes `project:releases`, `org:read`)
  authToken: process.env.SENTRY_AUTH_TOKEN,

  silent: true, // Suppresses all logs
  telemetry: false,
  sourcemaps: { disable: true },
  release: { create: false, finalize: false },

  // Routes browser requests to Sentry through a Next.js rewrite to circumvent ad-blockers
  // NB: cannot be enabled until we find a way to scrum cookies, otherwise it exceeds the cookie limit
  // tunnelRoute: '/monitoring',

  // Automatically tree-shake Sentry logger statements to reduce bundle size
  bundleSizeOptimizations: { excludeDebugStatements: true }
}

/**
 * @type {import('@nx/next/plugins/with-nx').WithNxOptions}
 **/
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'utfs.io'
      }
    ]
  }
}

module.exports = withSentryConfig(withNx(nextConfig), sentryBuildOptions)
