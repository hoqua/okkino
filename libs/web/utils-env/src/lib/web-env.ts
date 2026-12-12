import * as process from 'node:process'
import { z } from 'zod'

const webEnvSchema = z.object({
  stripe: z.object({
    secretKey: z.string(),
    endpointSecret: z.string()
  }),
  sentry: z.object({
    auth: z.string()
  }),
  db: z.object({
    POSTGRES_PRISMA_URL: z.string(),
    POSTGRES_URL_NON_POOLING: z.string()
  }),
  email: z.object({
    pass: z.string()
  }),
  // where Stripe sends the customer back to; never taken from the request in production
  siteUrl: z.string().url().optional()
})

type TWebEnv = z.infer<typeof webEnvSchema>

const getEnv =
  process.env['NODE_ENV'] === 'development' ? (env: TWebEnv) => env : webEnvSchema.parse

export const webEnv = getEnv({
  stripe: {
    secretKey: process.env['STRIPE_SECRET_KEY'],
    endpointSecret: process.env['STRIPE_ENDPOINT_SECRET']
  },
  sentry: {
    auth: process.env['SENTRY_AUTH_TOKEN']
  },
  db: {
    POSTGRES_PRISMA_URL: process.env['POSTGRES_PRISMA_URL'],
    POSTGRES_URL_NON_POOLING: process.env['POSTGRES_URL_NON_POOLING']
  },
  email: {
    pass: process.env['EMAIL_PASS']
  },
  siteUrl:
    process.env['NEXT_PUBLIC_SITE_URL'] ||
    (process.env['NODE_ENV'] === 'production' ? 'https://www.studiookkino.com' : undefined)
})

/**
 * Optional override of the Stripe API endpoint, used to point the server-side SDK at
 * stripe-mock (docker `stripe/stripe-mock`, http://localhost:12111) in local runs and e2e.
 * All three vars must be unset in production so the SDK uses api.stripe.com.
 */
export function getStripeConnectionOptions(): {
  host?: string
  port?: number
  protocol?: 'http' | 'https'
} {
  const host = process.env['STRIPE_API_HOST']
  if (!host) return {}

  return {
    host,
    port: Number(process.env['STRIPE_API_PORT'] || 12_111),
    protocol: (process.env['STRIPE_API_PROTOCOL'] as 'http' | 'https') || 'http'
  }
}
