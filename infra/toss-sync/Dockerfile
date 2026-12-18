FROM python:3.12-slim
WORKDIR /app
COPY infra/toss-sync/requirements-toss-worker.txt /app/requirements-worker.txt
COPY mcp_server/requirements.txt /app/requirements-mcp.txt
RUN pip install --no-cache-dir -r /app/requirements-worker.txt -r /app/requirements-mcp.txt
COPY scripts/kis_client.py scripts/sync_kis.py scripts/toss_client.py scripts/sync_toss.py scripts/toss_sync_worker.py /app/scripts/
COPY mcp_server /app/mcp_server
ENV PYTHONUNBUFFERED=1
EXPOSE 8765
CMD ["python3", "-m", "mcp_server", "--transport", "streamable-http", "--host", "0.0.0.0", "--port", "8765"]
