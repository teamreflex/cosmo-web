FROM busybox:1.37.0-musl AS busybox

FROM ghcr.io/erpc/erpc:0.5.0

# the image has no shell or http client, so the healthcheck brings its own
COPY --from=busybox /bin/busybox /bin/busybox
COPY apps/erpc/erpc.ts /erpc.ts

# the first check runs one interval in, after eRPC has ranked its whole pool:
# until its second ranking at 15s it routes only to the upstreams that were up at boot
HEALTHCHECK --interval=20s --timeout=5s --retries=3 \
  CMD ["/bin/busybox", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:4000/healthcheck"]

# without the path, a missing config makes eRPC serve from every public endpoint it knows
CMD ["/erpc-server", "--config", "/erpc.ts"]
