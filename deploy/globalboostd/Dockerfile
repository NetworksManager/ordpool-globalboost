# syntax=docker/dockerfile:1
# Optional GlobalBoost Core node (globalboostd only, no wallet, no GUI), built from source.
FROM ubuntu:24.04 AS build
ARG GLOBALBOOST_REPO=https://bitbucket.org/globalboost/globalboost-y.git
ARG GLOBALBOOST_REF=25.x
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential libtool autotools-dev automake pkg-config bsdmainutils python3 \
      libevent-dev libboost-dev git ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
RUN git clone --depth 1 --branch "$GLOBALBOOST_REF" "$GLOBALBOOST_REPO" .
# Older 25.x imports lost the executable bit on build scripts.
RUN find . -type f \( -name '*.sh' -o -name '*.py' \) -exec chmod +x {} + \
    && ./autogen.sh \
    && ./configure --disable-wallet --without-gui --disable-tests --disable-bench --disable-fuzz-binary \
         --without-miniupnpc --without-natpmp --disable-man --prefix=/opt/globalboost \
    && make -j"$(nproc)" -C src globalboostd globalboost-cli \
    && mkdir -p /opt/globalboost/bin \
    && strip src/globalboostd src/globalboost-cli \
    && cp src/globalboostd src/globalboost-cli /opt/globalboost/bin/

FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends libevent-2.1-7t64 libevent-pthreads-2.1-7t64 \
    && rm -rf /var/lib/apt/lists/* \
    && userdel -r ubuntu 2>/dev/null || true \
    && useradd -m -u 1000 bsty
# uid 1000 matches the API container's user, so it can read the RPC cookie file.
COPY --from=build /opt/globalboost/bin/ /usr/local/bin/
USER bsty
RUN mkdir -p /home/bsty/.globalboost
VOLUME ["/home/bsty/.globalboost"]
EXPOSE 8225 8226
ENTRYPOINT ["globalboostd"]
