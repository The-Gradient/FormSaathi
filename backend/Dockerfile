FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PATH="/srv/.venv/bin:$PATH"
WORKDIR /srv

# English and Hindi language data for reading scanned pages. Tesseract itself comes with tesserocr.
RUN apt-get update \
  && apt-get install -y --no-install-recommends tesseract-ocr-eng tesseract-ocr-hin \
  && rm -rf /var/lib/apt/lists/*
ENV TESSDATA_DIR=/usr/share/tesseract-ocr/5/tessdata

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
# Fails the build, not a visitor's upload, if OCR cannot start.
RUN python -c "import os, tesserocr; tesserocr.PyTessBaseAPI(path=os.environ['TESSDATA_DIR'], lang='eng+hin')"
COPY app ./app

USER nobody
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=4)"]
CMD ["uvicorn", "app.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
