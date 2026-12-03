#!/bin/bash

case "$1" in
  pip)
    echo "📦 Installing Python dependencies..."
    pip install -r backend/requirements.txt
    ;;
  uvicorn)
    echo "🚀 Starting FastAPI backend on port 8000..."
    cd backend && uvicorn main:app --host 0.0.0.0 --port 8000 --reload
    ;;
  http)
    echo "🌐 Starting Frontend server on port 5500..."
    python3 -m http.server 5500
    ;;
  all|"")
    echo "📦 Checking dependencies..."
    pip install -q -r backend/requirements.txt
    echo "🚀 Starting FastAPI backend on port 8000..."
    (cd backend && uvicorn main:app --host 0.0.0.0 --port 8000 --reload) &
    echo "🌐 Starting Frontend server on port 5500..."
    python3 -m http.server 5500
    ;;
  *)
    echo "❌ Unknown argument: '$1'"
    echo "Usage: ./start.sh [pip | uvicorn | http | all]"
    exit 1
    ;;
esac