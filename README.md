# Okkino

This project was generated using [Nx](https://nx.dev).

## Run

Prerequisites: Docker, Node 24 (`.nvmrc`), pnpm 10 (`corepack enable` picks the version from `package.json`)

1. `pnpm install`
2. `cp .local.env.example .local.env` (works as is for the storefront: stripe-mock, no SMTP, no Sentry)
3. `pnpm start:db && pnpm db:migrate:dev && pnpm db:seed:dev`
4. `pnpm start:web` (storefront, http://localhost:4200)
5. `pnpm start:web-admin` (admin, http://localhost:3000; needs Clerk and uploadthing keys in `.local.env`)

## Test

- `pnpm exec nx run-many -t lint test`
- `pnpm e2e:web`: Playwright suite in `apps/web-e2e` against the storefront. It starts the dev
  server and the stripe-mock container when they are not running; Postgres has to be up and seeded
  (step 3).

## Useful commands

### NX generators

- GeneratorName: @nrwl/nest:resource, @nrwl/js:library, @nrwl/next:app
- LibraryName: library name prefixed utils, shared, feature, ui, etc
- RootLibraryDirectory : root directory of the library (e.g. api, web, shared, etc)
- ScopeName : scope:api, scope:web, scope:shared, etc

```shell

# Feature lib: nx generate @nrwl/js:library --name=feature-user --directory=api --compiler=swc --buildable --tags "scope:api"
# Nest resource: nx g @nrwl/nest:resource --project=api-feature-user --directory=lib --type="graphql-code-first" --crud --name user
nx generate @nrwl/${GeneratorName} --name=${LibraryName} --directory=${RootLibraryDirectory} --compiler=swc --buildable --tags ${ScopeName}
```

## Understand your workspace

Run `nx graph` to see a diagram of the dependencies of your projects.

## Further help

Visit the [Nx Documentation](https://nx.dev) to learn more.
