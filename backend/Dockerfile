FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    AUTO_CREATE_TABLES=false \
    SEED_DEMO_DATA=false \
    PORT=8000

WORKDIR /app
# Dependencies first, so code changes do not reinstall them.
COPY pyproject.toml .
COPY app ./app
RUN pip install --no-cache-dir .

COPY . .
RUN useradd --create-home appuser && chown -R appuser /app
USER appuser

EXPOSE 8000
# Apply migrations and add demo data (only if the database is empty), then start the API.
CMD ["sh", "-c", "python -m app.prepare_db && uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
