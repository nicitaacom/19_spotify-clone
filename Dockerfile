# music.jokik.fi on the VPS - the same shape as outreach-tool's own image (builder + standalone runner).
# Why not Cloudflare any more: a long song proxied through the Worker hits "Worker exceeded resource limits"
# (error 1102) and the whole site answers 503 once the plan's CPU time for the day is used up (the 11xx errors).
FROM node:25-alpine AS builder

WORKDIR /srv/music

RUN npm install pnpm@11.5.0 -g

COPY package.json pnpm-lock.yaml* pnpm-workspace.yaml ./
# --ignore-scripts: sharp's native download, the supabase CLI binary, workerd and esbuild postinstalls all stay out -
# none of them runs during `next build`; sharp is installed fresh in the runner below
RUN pnpm install --frozen-lockfile --ignore-scripts

COPY . .

# Next.js inlines public configuration during the build. Coolify supplies server credentials at runtime.
ARG NEXT_PUBLIC_PRODUCTION_URL
ENV NEXT_PUBLIC_PRODUCTION_URL=$NEXT_PUBLIC_PRODUCTION_URL

ARG NEXT_PUBLIC_SITE_URL
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL

ARG NEXT_PUBLIC_SUPABASE_URL
ENV NEXT_PUBLIC_SUPABASE_URL=$NEXT_PUBLIC_SUPABASE_URL

ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=$NEXT_PUBLIC_SUPABASE_ANON_KEY

ARG NEXT_PUBLIC_PUSHER_APP_KEY
ENV NEXT_PUBLIC_PUSHER_APP_KEY=$NEXT_PUBLIC_PUSHER_APP_KEY

ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_LIVE
ENV NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_LIVE=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_LIVE

ARG NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_TEST
ENV NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_TEST=$NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY_TEST

ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ENV NEXT_PUBLIC_TURNSTILE_SITE_KEY=$NEXT_PUBLIC_TURNSTILE_SITE_KEY

ENV NODE_ENV=production
RUN pnpm build

# ---

FROM node:25-alpine

WORKDIR /srv/music

COPY --from=builder /srv/music/.next/standalone ./
COPY --from=builder /srv/music/.next/static ./.next/static
COPY --from=builder /srv/music/public ./public
# sharp (next/image for the covers): pnpm's .pnpm symlinks do not survive standalone tracing and --ignore-scripts
# skipped its native download above - so it is installed fresh with npm here and Next is pointed straight at it
RUN mkdir -p /tmp/sharp /srv/music/node_modules && cd /tmp/sharp && \
    npm init -y > /dev/null && \
    npm install sharp@latest --omit=dev && \
    rm -rf /srv/music/node_modules/sharp /srv/music/node_modules/@img && \
    cp -r node_modules/. /srv/music/node_modules/ && \
    rm -rf /tmp/sharp
# standalone server.js serves static from ./.next/static and public from ./public

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV NEXT_SHARP_PATH=/srv/music/node_modules/sharp

# Coolify's own healthcheck runs `curl || wget`: alpine's wget stops at ::1 while Next listens on IPv4 only,
# curl walks on to 127.0.0.1 - same note as outreach-tool's image
RUN apk add --no-cache curl

EXPOSE 3000

CMD ["node", "server.js"]
