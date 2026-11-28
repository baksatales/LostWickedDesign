# Baksa Tales Preprod Server

## Oracle Cloud Compute Instance

| Field | Value |
|-------|-------|
| URL | http://preprod.baksatales.com/ |
| Public IP | 129.225.98.79 |
| User | ubuntu |
| SSH key | ~/Downloads/ssh-key-2026-11-18.key |

## SSH

```bash
ssh -i ~/Downloads/ssh-key-2026-11-18.key ubuntu@129.225.98.79
```

## Useful server paths

```bash
# Built files
ls -la /home/ubuntu/baksa/artifacts/baksa-tales/dist/public/

# Webhook deploy service
sudo systemctl status webhook

# Nginx error log
sudo tail -20 /var/log/nginx/error.log

# Trigger a manual redeploy (if webhook script exists)
cd /home/ubuntu/baksa && git pull && ./deploy.sh
```
