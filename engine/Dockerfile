# Blood toolchain and packages, sealed inside a container. Nothing is installed on the host.
FROM debian:trixie-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends clang lld libc6-dev git ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Official release, pinned by SHA-256. The build fails if the file differs.
ADD --checksum=sha256:657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce \
    https://github.com/anomalyco/blood/releases/download/v0.0.28/blood-0.0.28-linux-arm64.tar.gz /tmp/blood.tar.gz
RUN mkdir /opt/blood && tar -xzf /tmp/blood.tar.gz -C /opt/blood && rm /tmp/blood.tar.gz

ENV PATH="/opt/blood:${PATH}"
RUN useradd --create-home demo
USER demo

# package.lock holds a hash for every package. They are fetched once, so a build needs no network.
COPY package.blood package.lock /home/demo/fetch/
RUN cd /home/demo/fetch && BLOOD_PKG_CACHE=/home/demo/pkgs blood pkg fetch
WORKDIR /home/demo
