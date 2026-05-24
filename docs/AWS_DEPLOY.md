# BanksBook — AWS Deployment Guide

This guide deploys BanksBook to a single VPS / EC2 instance for a CA firm,
or a small-team enterprise. For multi-region production you'd split the AI
service onto its own auto-scaling group.

## Recommended sizing

| Tier            | Instance       | vCPU | RAM | Disk  | Notes                                    |
|-----------------|----------------|------|-----|-------|------------------------------------------|
| Small (1 CA)    | `t3.medium`    | 2    | 4G  | 30G   | up to ~50k txns/year                     |
| Medium (firm)   | `t3.large`     | 2    | 8G  | 80G   | up to ~5L txns/year                      |
| Large           | `c6i.xlarge` + RDS | 4 | 8G  | EBS   | offload Postgres to RDS, EFS for uploads |

## Option A — Single EC2 with Docker Compose

1. Launch **Ubuntu 24.04** EC2 with the sizing above and an Elastic IP.
2. Open Security Group ports: `22, 80, 443`. Internal services (4000/8000/5432/6379) stay closed.
3. SSH in:

   ```bash
   sudo apt update && sudo apt install -y docker.io docker-compose-plugin git nginx certbot python3-certbot-nginx
   sudo usermod -aG docker ubuntu && newgrp docker
   ```

4. Clone and configure:

   ```bash
   git clone <repo> /opt/banksbook
   cd /opt/banksbook
   cp .env.example .env
   # edit .env: set strong JWT_SECRET, DATABASE_URL, BOOTSTRAP_ADMIN_PASSWORD,
   # DATA_ENCRYPTION_KEY, LLM_PROVIDER=ollama|deepseek|none, etc.
   ./scripts/setup.sh
   ```

5. Install **nginx** in front of the frontend + API:

   ```nginx
   # /etc/nginx/sites-available/banksbook
   server {
     server_name banksbook.example.com;
     location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $remote_addr;
     }
     location /api/ {
       proxy_pass http://127.0.0.1:4000;
       proxy_set_header Host $host;
       proxy_set_header X-Forwarded-For $remote_addr;
       client_max_body_size 100m;
     }
   }
   ```

   ```bash
   sudo ln -s /etc/nginx/sites-available/banksbook /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d banksbook.example.com
   ```

6. **Backups**:

   ```bash
   # cron @daily
   docker compose exec -T postgres pg_dump -U banksbook -Fc banksbook \
     | aws s3 cp - s3://my-bucket/banksbook/$(date +\%F).dump
   ```

## Option B — Production split

- **RDS Postgres 16** (Multi-AZ, encrypted at rest, automated backups).
- **ElastiCache Redis** (cluster mode disabled; t3.micro is enough).
- **ECR** for the three images (`backend`, `ai-service`, `frontend`).
- **ECS Fargate** for stateless services (or Auto Scaling Group with EC2).
- **EFS** mounted at `/data/uploads` so the API and AI service share the same
  upload volume (or move uploads to **S3** — change `UPLOAD_DIR` to use the
  S3 SDK in `routes/uploads.ts`).
- **ALB** in front (HTTP/2, ACM certificate). Two target groups: `frontend:3000`
  and `backend:4000` (path-based routing on `/api/*`).
- **Route53** record pointing to the ALB.
- **CloudWatch Logs** sidecar per task; alarms on 5xx rate and Postgres CPU.
- **Secrets Manager** for `JWT_SECRET`, `DEEPSEEK_API_KEY`, `DATA_ENCRYPTION_KEY`.

## CI/CD

A GitHub Actions skeleton:

```yaml
name: deploy
on: [push]
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with: { role-to-assume: arn:aws:iam::...:role/gha, aws-region: ap-south-1 }
      - run: |
          docker build -t $ECR/banksbook-backend  ./backend
          docker build -t $ECR/banksbook-ai       ./ai-service
          docker build -t $ECR/banksbook-frontend ./frontend
          docker push $ECR/banksbook-backend
          docker push $ECR/banksbook-ai
          docker push $ECR/banksbook-frontend
      - run: aws ecs update-service --cluster banksbook --service backend  --force-new-deployment
      - run: aws ecs update-service --cluster banksbook --service ai       --force-new-deployment
      - run: aws ecs update-service --cluster banksbook --service frontend --force-new-deployment
```

## Hardening checklist

- [ ] Rotate `JWT_SECRET` and `DATA_ENCRYPTION_KEY` (32+ bytes random).
- [ ] Disable password login for the OS; SSH key only.
- [ ] AWS GuardDuty + Config + CloudTrail.
- [ ] Postgres SSL forced (`sslmode=require`).
- [ ] `BOOTSTRAP_ADMIN_PASSWORD` rotated immediately after first login.
- [ ] Enable 2FA in `users.totp_secret` once UI flow is shipped.
- [ ] Quarterly access review using `audit_logs`.
