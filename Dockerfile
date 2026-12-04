# Public demo image: the web app on the public port, with the api and the simulated Pix
# provider running inside the same container (only the web app is reachable from outside).
FROM node:24-slim

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    NEXT_TELEMETRY_DISABLED=1
RUN corepack enable

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile

# The simulated bank is served under the app's own origin (/banco/*); Next.js reads this at build time.
RUN SIMULATED_BANK_URL=http://127.0.0.1:4001 pnpm --filter @cota/web build

# Times shown to the person (e.g. "Válido até 14:32" in the sale sentence) use Brasília time.
ENV NODE_ENV=production \
    TZ=America/Sao_Paulo
EXPOSE 3000
CMD ["bash", "scripts/start-demo.sh"]
