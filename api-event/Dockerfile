FROM php:8.4-cli-alpine AS php-base

RUN apk add --no-cache icu-libs libzip oniguruma \
    && apk add --no-cache --virtual .build-deps $PHPIZE_DEPS icu-dev libzip-dev oniguruma-dev \
    && docker-php-ext-install -j"$(nproc)" bcmath intl mbstring pdo_mysql \
    && apk del .build-deps

WORKDIR /app

FROM php-base AS build
COPY --from=composer:2.8 /usr/bin/composer /usr/local/bin/composer
COPY api-event/composer.json api-event/composer.lock ./
RUN composer install \
    --no-dev \
    --no-interaction \
    --no-progress \
    --no-scripts \
    --prefer-dist \
    --optimize-autoloader
COPY api-event ./
RUN mkdir -p \
      bootstrap/cache \
      storage/app/private \
      storage/app/public \
      storage/framework/cache/data \
      storage/framework/sessions \
      storage/framework/views \
      storage/logs \
    && composer dump-autoload \
      --no-dev \
      --no-interaction \
      --classmap-authoritative

FROM php-base AS runtime
RUN addgroup -S candidate && adduser -S -G candidate -u 10001 candidate
COPY --from=build --chown=candidate:candidate /app /app
COPY api-event/docker/entrypoint.sh /usr/local/bin/candidate-entrypoint
RUN chmod 0555 /usr/local/bin/candidate-entrypoint \
    && chown -R candidate:candidate /app/storage /app/bootstrap/cache /app/public

USER candidate
EXPOSE 4024
ENV APP_ENV=production \
    APP_DEBUG=false \
    PORT=4024 \
    BIND_HOST=127.0.0.1

ENTRYPOINT ["/usr/local/bin/candidate-entrypoint"]
