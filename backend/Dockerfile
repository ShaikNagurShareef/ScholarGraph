FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 UV_SYSTEM_PYTHON=1 PORT=7860
RUN useradd -m -u 1000 app && pip install uv==0.5.11
WORKDIR /app
COPY pyproject.toml README.md* ./
COPY src ./src
RUN uv pip install --system .
USER app
EXPOSE 7860
CMD ["sh", "-c", "uvicorn scholargraph.api:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*' --timeout-keep-alive 75"]
