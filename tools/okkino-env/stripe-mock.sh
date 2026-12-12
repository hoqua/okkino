#!/usr/bin/env sh
# Starts (or re-attaches to) the stripe-mock container used by apps/web for local checkout.
# Used by apps/web-e2e/playwright.config.ts as a webServer; also fine to run by hand.
# Ports: 12111 (HTTP), 12112 (HTTPS). The app points at it with STRIPE_API_HOST/PORT/PROTOCOL in .local.env.
set -eu
NAME=okkino-stripe-mock
if [ -z "$(docker ps -q -f name="^${NAME}$")" ]; then
  if [ -n "$(docker ps -aq -f name="^${NAME}$")" ]; then
    docker start "$NAME" >/dev/null
  else
    docker run -d --name "$NAME" -p 12111:12111 -p 12112:12112 stripe/stripe-mock:latest >/dev/null
  fi
fi
echo "stripe-mock running as container $NAME on http://localhost:12111"
# keep the foreground so Playwright's webServer has a process to own; the container outlives it.
exec docker logs -f "$NAME"
