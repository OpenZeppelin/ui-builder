# Build stage
FROM node:22-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS builder

WORKDIR /builder

# Set NODE_ENV to development to ensure devDependencies are installed for the build
ENV NODE_ENV=development

# Accept build argument for export environment
# - 'local': workspace:* dependencies for CLI/development
# - 'staging': same published versions as production (an RC only when versions.ts records one)
# - 'production': stable published versions for users
ARG VITE_EXPORT_ENV=production
ENV VITE_EXPORT_ENV=$VITE_EXPORT_ENV

# Accept build argument for analytics feature flag
# - 'true': Enable Google Analytics tracking
# - 'false' or unset: Disable analytics (default for security/privacy)
ARG VITE_APP_CFG_FEATURE_FLAG_ANALYTICS_ENABLED=false
ENV VITE_APP_CFG_FEATURE_FLAG_ANALYTICS_ENABLED=$VITE_APP_CFG_FEATURE_FLAG_ANALYTICS_ENABLED

# Disable mainnet network selection on hosted UI Builder deployments
ARG VITE_APP_CFG_FEATURE_FLAG_MAINNET_NETWORKS_DISABLED=false
ENV VITE_APP_CFG_FEATURE_FLAG_MAINNET_NETWORKS_DISABLED=$VITE_APP_CFG_FEATURE_FLAG_MAINNET_NETWORKS_DISABLED

# Accept build argument for Google Analytics tag ID
ARG VITE_GA_TAG_ID
ENV VITE_GA_TAG_ID=$VITE_GA_TAG_ID



# Install build dependencies required for native Node.js modules
# node-gyp (used by some dependencies) requires python and build-essential
# 'python-is-python3' is used in newer Debian-based images instead of 'python'
RUN apt-get update && apt-get install -y python-is-python3 build-essential && rm -rf /var/lib/apt/lists/*

# Clear any potential corrupted Node.js cache that might cause gyp issues
RUN rm -rf /root/.cache/node-gyp /root/.npm /root/.node-gyp || true

# Install pnpm through corepack, at the version pinned by "packageManager" in package.json
RUN corepack enable pnpm

# Copy all source code first, which is necessary for pnpm workspaces
COPY . .

# Step 1: Install dependencies from frozen lockfile (exact production dependency tree)
# Retry once on failure after clearing possible corrupted caches to avoid node-gyp issues
RUN pnpm install --frozen-lockfile || (echo "Install failed, clearing caches and retrying..." && rm -rf /root/.cache/node-gyp /root/.npm /root/.node-gyp && pnpm install --frozen-lockfile)

# Step 2: Surgically override adapter packages for staging builds.
# When ADAPTER_DIST_TAG is set (e.g. "rc"), the resolution script queries npm for
# both the requested dist-tag and "latest", picks the newer version per adapter, and
# runs `pnpm add --save-exact` for only those packages. All non-adapter dependencies
# remain byte-for-byte identical to the frozen lockfile from Step 1.
# When ADAPTER_DIST_TAG is unset (production), this step is a no-op.
ARG ADAPTER_DIST_TAG
RUN if [ -n "$ADAPTER_DIST_TAG" ]; then \
      node scripts/resolve-staging-adapters.cjs "$ADAPTER_DIST_TAG"; \
    fi

# Build all packages in the correct order
# This step now uses Docker BuildKit secrets to securely pass API keys
# The secrets are only available during this RUN command and won't be stored in the image
RUN --mount=type=secret,id=etherscan_api_key \
    --mount=type=secret,id=routescan_api_key \
    sh -c '\
        if [ -f /run/secrets/etherscan_api_key ]; then \
            export VITE_APP_CFG_SERVICE_ETHERSCANV2_API_KEY=$(cat /run/secrets/etherscan_api_key); \
        else \
            echo "Warning: Building without Etherscan API key"; \
        fi && \
        if [ -f /run/secrets/routescan_api_key ]; then \
            export VITE_APP_CFG_SERVICE_ROUTESCAN_API_KEY=$(cat /run/secrets/routescan_api_key); \
        else \
            echo "Warning: Building without Routescan API key"; \
        fi && \
        pnpm build'

# Static file server for the runtime stage: 'serve', installed with npm ci from the
# lockfile in docker/serve, so every package is pinned by version and integrity hash.
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS server

WORKDIR /server
COPY docker/serve/package.json docker/serve/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

# Runtime stage: Alpine node image, trimmed to what serving the static build needs
FROM node:22-alpine@sha256:1314fb30ec37592d5845e5a160d522c0e680972aa534549940b8d73bde88481a AS runner

# Set NODE_ENV to production for the final runtime image
ENV NODE_ENV=production

WORKDIR /builder

# The runtime only needs node, a shell and serve. Remove the package managers
# (apk with its openssl and zlib, npm, corepack, yarn) and busybox's TLS helper:
# node does not link them, and they are what the image scanner flags.
RUN apk del --no-cache apk-tools ssl_client && \
    rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg

# Install 'serve' from the server stage and put its binary on PATH
COPY --from=server /server/node_modules /opt/server/node_modules
ENV PATH=/opt/server/node_modules/.bin:$PATH

# Copy the built application from the builder stage
COPY --from=builder /builder/apps/builder/dist ./dist

# serve config, read with --config. Only paths without a dot (app routes) fall back to
# index.html; a missing file, such as an old or new /assets/*.js during a rolling deploy,
# gets a 404 instead of index.html with 200, which the CDN would cache as JavaScript.
# index.html and the public files are sent with no-cache, hashed /assets/* with a one-year
# immutable cache, and the 404 page with no-store. serve matches header rules against the
# file it sends, so a 404 only avoids the /assets/* rule when 404.html exists in dist.
COPY docker/serve/serve.json /opt/server/serve.json
COPY docker/serve/404.html ./dist/404.html

# Expose the port the app will run on
EXPOSE 3000

# Start the server to serve the static files from the 'dist' folder. No -s (--single): it
# rewrites every missing path, files included, to index.html
CMD ["serve", "dist", "-l", "3000", "--config", "/opt/server/serve.json"]
