FROM python:3.11-slim

WORKDIR /app

# Prevent Python from writing .pyc and buffer stdout
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1
ENV KIRANA_DATA_DIR=/data

# Install dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Create volume directory for persistent SQLite data
RUN mkdir -p /data

# Copy project files
COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY static/ ./static/
COPY nlp_parser.py ./nlp_parser.py
COPY sample_inventory.csv ./sample_inventory.csv

# Expose port
EXPOSE 8000

# Start KiranaVoice application
CMD ["uvicorn", "backend.main:app", "--host", "0.0.0.0", "--port", "8000"]
