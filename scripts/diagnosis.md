# ScholarBase: next 524/503 incident

Run these steps before restarting anything. They preserve the evidence needed
to identify whether the problem is the app, database, host, or proxy.

## 1. Capture the report

From the repository directory on your computer:

```bash
date -u

scp -i ~/.ssh/scholarbase_oracle \
  scripts/diagnose-origin-524.sh \
  ubuntu@100.114.43.64:/tmp/diagnose-origin-524.sh

ssh -i ~/.ssh/scholarbase_oracle ubuntu@100.114.43.64 \
  'bash /tmp/diagnose-origin-524.sh --since "30 minutes ago"' \
  | tee "diagnosis-$(date -u +%Y%m%dT%H%M%SZ).txt"
```

## 2. Check whether the app is alive

SSH into the host:

```bash
ssh -i ~/.ssh/scholarbase_oracle ubuntu@100.114.43.64
```

Find the current production container:

```bash
APP_CONTAINER=$(sudo docker ps --format '{{.Names}}\t{{.Image}}' \
  | awk '$2 ~ /scholarbase:production$/ {print $1; exit}')
echo "$APP_CONTAINER"
```

Run both health checks:

```bash
sudo docker exec "$APP_CONTAINER" \
  curl -i --max-time 5 http://127.0.0.1:3000/api/health

sudo docker exec "$APP_CONTAINER" \
  curl -i --max-time 8 'http://127.0.0.1:3000/api/health?deep=1'
```

Interpretation:

- Shallow health fails: Node, the container, or the host is stalled.
- Shallow health works but deep health fails: PostgreSQL/Supavisor/pool issue.
- Both work but the public site returns 524: proxy/routing or intermittent host saturation.

## 3. Check slow database queries

Slow-query logging is enabled at 5 seconds on both databases:

```bash
sudo docker logs --since 30m supabase-db-wymwfhtdtx1numd0ulns7fx8 \
  | grep 'duration:'

sudo docker logs --since 30m supabase-db-1gzzigqz5jnyp8nsmjxzcauc \
  | grep 'duration:'
```

If a query appears, save the query and duration. Do not raise timeouts or add
indexes during the incident.

## 4. Check host pressure

```bash
cat /proc/loadavg
free -m
sudo docker stats --no-stream
dmesg -T | grep -i -E 'oom|killed process' || true
```

On this 2-CPU host, load consistently above `2`, heavy swap use, or OOM output
means the host is saturated. Check Coolify for PDF enrichment, embeddings,
trending, journal-about, and staging jobs competing with production.

## 5. Reset logging after collecting evidence

Run these from the repository directory on your computer:

```bash
bash scripts/set-postgres-slow-logging.sh \
  --container supabase-db-wymwfhtdtx1numd0ulns7fx8 --reset

bash scripts/set-postgres-slow-logging.sh \
  --container supabase-db-1gzzigqz5jnyp8nsmjxzcauc --reset
```

The logging helper only changes PostgreSQL diagnostic logging. It does not
restart containers, cancel queries, or modify application data. If a database
container name changes after a redeploy, list the current names with:

```bash
sudo docker ps --format '{{.Names}}\t{{.Image}}' | grep '^supabase-db-'
```
