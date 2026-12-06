# Built from the repo root, like the other apps. The server has no runtime dependencies, so it runs from source.
FROM oven/bun:1.4.4-slim
WORKDIR /app/apps/maintenance-web
ENV NODE_ENV=production
# coolify's healthcheck needs curl or wget, busybox is static and acts as wget by name
COPY --from=busybox:1.37-musl /bin/busybox /usr/local/bin/wget
COPY apps/web/public/favicon.ico /app/apps/web/public/favicon.ico
COPY apps/maintenance-web/src ./src
CMD ["bun", "run", "--bun", "./src/main.ts"]
