# syntax=docker/dockerfile:1

FROM python:3.12-slim AS builder

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

WORKDIR /app

# Install dependencies into /app/.venv without editable/dev packages
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

COPY pyproject.toml uv.lock README.md ./

ARG INSTALL_AI=false
RUN if [ "$INSTALL_AI" = "true" ]; then \
        uv sync --frozen --no-dev --no-install-project --extra ai; \
    else \
        uv sync --frozen --no-dev --no-install-project; \
    fi

FROM python:3.12-slim AS runtime

RUN groupadd --system appuser && \
    useradd --system --gid appuser --create-home appuser

WORKDIR /app

COPY --from=builder /app/.venv /app/.venv
COPY app ./app
COPY pyproject.toml README.md ./

RUN chown -R appuser:appuser /app

USER appuser

ENV PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:5000/api/health', timeout=3)" || exit 1

# Single worker with 4 threads to stay within free-tier 512 MB RAM limits
CMD ["gunicorn", "-w", "1", "-k", "gthread", "--threads", "4", "-b", "0.0.0.0:5000", "app:create_app()"]
