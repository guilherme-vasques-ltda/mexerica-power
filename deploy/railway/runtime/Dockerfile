# Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
FROM ghcr.io/guilherme-vasques-ltda/mexerica-runtime:0.1.98-claude-code
USER root
# Railway mounts one volume per service. Keep workspaces on the home volume too.
RUN rmdir /workspace && ln -s /home/node/workspace /workspace
COPY --chmod=755 start.sh /usr/local/bin/nuphos-railway-start
ENTRYPOINT ["tini", "--", "/usr/local/bin/nuphos-railway-start"]
CMD ["openab", "run", "-c", "/etc/openab/config.toml"]
