FROM python:3.11-slim

# Non-root user — dialout group gives access to serial devices (/dev/ttyUSB*)
RUN groupadd -r cps && useradd -r -g cps -G dialout cps

WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/ ./backend/
COPY frontend/ ./frontend/

# Inject git SHA into build-info.js (falls back to 'dev' for local builds)
ARG GIT_SHA=dev
RUN printf 'window.BUILD_SHA="%s";\n' "${GIT_SHA}" > /app/frontend/js/build-info.js

RUN mkdir -p /app/backend/codeplugs \
    && chown -R cps:cps /app

USER cps

WORKDIR /app/backend

EXPOSE 5001

CMD ["python", "anytone_server.py"]
