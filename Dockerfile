FROM python:3.13-slim
RUN pip install --no-cache-dir "uv>=0.9"
WORKDIR /app
ENV UV_LINK_MODE=copy PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 PATH=/app/.venv/bin:$PATH
COPY pyproject.toml uv.lock README.md LICENSE ./
RUN uv sync --frozen --no-dev --no-install-project --no-cache
COPY fjordwatch fjordwatch
COPY web web
RUN uv sync --frozen --no-dev --no-cache \
    && useradd --create-home --uid 10001 fjordwatch \
    && install -d -o fjordwatch sitio
USER fjordwatch
EXPOSE 8000
HEALTHCHECK --start-period=60s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health', timeout=4)"]
# Si el proveedor de datos no responde, la API arranca igual, sin panel.
CMD ["sh", "-c", "python -m fjordwatch.panel sitio || echo 'dashboard not generated'; exec uvicorn fjordwatch.api:app --host 0.0.0.0 --port 8000"]
