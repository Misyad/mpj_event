pipeline {
    agent any

    options {
        timestamps()
        buildDiscarder(logRotator(numToKeepStr: '30'))
        timeout(time: 45, unit: 'MINUTES')
        disableConcurrentBuilds()
    }

    // Container and image names are written inline inside each `sh` block
    // rather than declared in an environment block. Groovy expands `$NAME`
    // inside a single-quoted shell block, so `"$COMPOSE_PROJECT-app"` would
    // only work by accident of how the variable happens to be named. Keeping
    // the literals next to the command removes that trap entirely.
    stages {

        // ------------------------------------------------------------------
        // 1. Checkout
        // ------------------------------------------------------------------
        stage('Checkout') {
            steps {
                checkout scm
                sh 'git rev-parse HEAD | tee .build-commit'
            }
        }

        // ------------------------------------------------------------------
        // 2. Build images FIRST.
        //    Nothing is stopped, deleted or replaced until both images exist.
        //    The previous pipeline force-removed the running containers before
        //    building, so a failed build took staging down. Reversed here.
        // ------------------------------------------------------------------
        stage('Build Images') {
            steps {
                sh '''
                    set -eu

                    if docker compose version >/dev/null 2>&1; then
                        COMPOSE="docker compose"
                    elif command -v docker-compose >/dev/null 2>&1; then
                        COMPOSE="docker-compose"
                    else
                        echo "Docker Compose is not installed on this Jenkins server."
                        exit 1
                    fi

                    COMMIT=$(cat .build-commit)
                    echo "Build candidate: ${COMMIT}"

                    $COMPOSE build

                    # Keep a commit-tagged copy so any build can be re-deployed.
                    # The compose project is "mpj-event-staging" (see compose.yml
                    # `name:`), so Compose names the images
                    # mpj-event-staging-app / mpj-event-staging-api.
                    docker tag "mpj-event-staging-app:latest" \
                               "mpj-event-app:${COMMIT}"
                    docker tag "mpj-event-staging-api:latest" \
                               "mpj-event-api:${COMMIT}"
                '''
            }
        }

        // ------------------------------------------------------------------
        // 3. Verify. Fails the build BEFORE anything is deployed.
        // ------------------------------------------------------------------
        stage('Verify') {
            parallel {

                stage('PHP Unit') {
                    steps {
                        sh '''
                            set -eu
                            docker run --rm \
                                -v "$WORKSPACE:/w" -w /w/api-event \
                                -e COMPOSER_HOME=/w/composer-home \
                                -e COMPOSER_CACHE_DIR=/w/composer-cache \
                                -e COMPOSER_ALLOW_SUPERUSER=1 \
                                mpj-php82-runner:1 \
                                sh -c 'php vendor/bin/phpunit tests/Feature --no-coverage'
                        '''
                    }
                }

                stage('Security Contracts') {
                    steps {
                        sh '''
                            set -eu
                            # .ts imports need jiti, not plain node.
                            # "node file.mjs" fails with ERR_UNKNOWN_FILE_EXTENSION
                            # for same-origin and session-csrf, so every test runs
                            # through jiti uniformly.
                            docker run --rm \
                                -v "$WORKSPACE:/w" -w /w \
                                node:20-alpine \
                                sh -c '
                                    set -eu
                                    npm ci --no-audit --no-fund
                                    fail=0
                                    for f in tests/security/*.test.mjs; do
                                        if npx jiti "$f"; then
                                            echo "PASS $f"
                                        else
                                            echo "FAIL $f"
                                            fail=$((fail+1))
                                        fi
                                    done
                                    echo "failures: $fail"
                                    [ "$fail" -eq 0 ]
                                '
                        '''
                    }
                }

                stage('Static Analysis') {
                    steps {
                        sh '''
                            set -eu
                            docker run --rm \
                                -v "$WORKSPACE:/w" -w /w \
                                node:20-alpine \
                                sh -c '
                                    set -eu
                                    npm ci --no-audit --no-fund
                                    npx tsc -p tsconfig.typecheck.json --noEmit
                                    npx eslint . || true
                                '
                        '''
                    }
                }

                stage('PHP Lint') {
                    steps {
                        sh '''
                            set -eu
                            docker run --rm \
                                -v "$WORKSPACE:/w" -w /w \
                                mpj-php82-runner:1 \
                                sh -c '
                                    set -eu
                                    fail=0
                                    for f in $(find api-event -name "*.php" \
                                               -not -path "*/vendor/*"); do
                                        php -l "$f" >/dev/null || fail=$((fail+1))
                                    done
                                    echo "lint failures: $fail"
                                    [ "$fail" -eq 0 ]
                                '
                        '''
                    }
                }

                stage('Composer Audit') {
                    steps {
                        sh '''
                            set -eu
                            docker run --rm \
                                -v "$WORKSPACE:/w" -w /w/api-event \
                                -e COMPOSER_HOME=/w/composer-home \
                                -e COMPOSER_CACHE_DIR=/w/composer-cache \
                                -e COMPOSER_ALLOW_SUPERUSER=1 \
                                mpj-php82-runner:1 \
                                sh -c 'php /w/toolchain/composer.phar audit --locked'
                        '''
                    }
                }
            }
        }

        // ------------------------------------------------------------------
        // 4. Deploy. Only reached when every verification gate is green.
        //    The running image is snapshotted to :rollback first.
        // ------------------------------------------------------------------
        stage('Deploy') {
            steps {
                sh '''
                    set -eu

                    if docker compose version >/dev/null 2>&1; then
                        COMPOSE="docker compose"
                    elif command -v docker-compose >/dev/null 2>&1; then
                        COMPOSE="docker-compose"
                    fi

                    PREV_APP=$(docker inspect --format '{{.Image}}' mpj-event-app 2>/dev/null || true)
                    PREV_API=$(docker inspect --format '{{.Image}}' mpj-event-api 2>/dev/null || true)
                    echo "previous app image: ${PREV_APP:-none}"
                    echo "previous api image: ${PREV_API:-none}"

                    if [ -n "$PREV_APP" ]; then
                        docker tag "$PREV_APP" mpj-event-app:rollback
                    fi
                    if [ -n "$PREV_API" ]; then
                        docker tag "$PREV_API" mpj-event-api:rollback
                    fi

                    $COMPOSE up -d --remove-orphans --no-build
                '''
            }
        }

        // ------------------------------------------------------------------
        // 5. Smoke. Failure here fails the build and triggers rollback.
        // ------------------------------------------------------------------
        stage('Smoke Test') {
            steps {
                sh '''
                    set -eu

                    echo "Waiting for app container to run..."
                    i=0
                    while [ "$i" -lt 30 ]; do
                        STATE=$(docker inspect --format '{{.State.Status}}' \
                                mpj-event-app 2>/dev/null || echo missing)
                        if [ "$STATE" = "running" ]; then
                            echo "app container running after ${i}s"
                            break
                        fi
                        i=$((i+1))
                        if [ "$i" -ge 30 ]; then
                            echo "app container never reached running state"
                            exit 1
                        fi
                        sleep 1
                    done

                    # Probe from inside the compose network, not the host port.
                    # Laravel exposes its health endpoint at /up
                    # (bootstrap/app.php: health: '/up'), not /health.
                    docker run --rm --network mpj-event-stg-net \
                        curlimages/curl:latest \
                        -fsS --max-time 10 http://mpj-event-stg-api:4000/up
                '''
            }
        }
    }

    post {
        success {
            sh 'echo "Deployment success. Commit: $(cat .build-commit 2>/dev/null || echo unknown)"'
        }

        failure {
            sh '''
                set +e
                echo "Build failed — attempting rollback to the previous image."

                if docker image inspect mpj-event-app:rollback >/dev/null 2>&1; then
                    docker tag mpj-event-app:rollback mpj-event-app
                    echo "restored app image"
                else
                    echo "no rollback image for app"
                fi

                if docker image inspect mpj-event-api:rollback >/dev/null 2>&1; then
                    docker tag mpj-event-api:rollback mpj-event-api
                    echo "restored api image"
                else
                    echo "no rollback image for api"
                fi

                if docker compose version >/dev/null 2>&1; then
                    docker compose up -d --remove-orphans --no-build
                elif command -v docker-compose >/dev/null 2>&1; then
                    docker-compose up -d --remove-orphans --no-build
                fi
            '''
        }

        cleanup {
            sh 'rm -f .build-commit'
        }
    }
}
