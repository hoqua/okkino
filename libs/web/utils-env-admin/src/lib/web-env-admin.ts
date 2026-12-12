import * as process from 'node:process'
import { z } from 'zod'

const webAdminEnvSchema = z.object({
  auth: z.object({
    publicKey: z.string(),
    secretKey: z.string()
  }),
  stripe: z.object({
    secretKey: z.string()
  }),
  deployHook: z.string().url(),
  // uploadthing v7 reads UPLOADTHING_TOKEN itself (it replaced UPLOADTHING_SECRET and
  // UPLOADTHING_APP_ID). Listed here so that a deploy without it fails at validation, not at the
  // first upload in the admin.
  uploadthing: z.object({
    token: z.string()
  }),
  email: z.object({
    pass: z.string()
  })
})

type TWebAdminEnv = z.infer<typeof webAdminEnvSchema>

const getEnv =
  process.env['NODE_ENV'] === 'development' ? (env: TWebAdminEnv) => env : webAdminEnvSchema.parse

export const webAdminEnv = getEnv({
  auth: {
    publicKey: process.env['NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY'],
    secretKey: process.env['CLERK_SECRET_KEY']
  },
  stripe: {
    secretKey: process.env['STRIPE_SECRET_KEY']
  },
  deployHook: process.env['DEPLOY_HOOK_URL'],
  uploadthing: {
    token: process.env['UPLOADTHING_TOKEN']
  },
  email: {
    pass: process.env['EMAIL_PASS']
  }
})
