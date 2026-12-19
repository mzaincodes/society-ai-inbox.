#!/bin/sh
set -e
echo "› applying database migrations"
npx prisma migrate deploy
# Seed demo data on first start (or always when SEED_ON_START=always)
COUNT=$(node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.plot.count().then(c=>{console.log(c);return p.\$disconnect()}).catch(()=>{console.log(0)})")
if [ "$COUNT" = "0" ] || [ "$SEED_ON_START" = "always" ]; then
  echo "› seeding demo data"
  npx tsx prisma/seed.ts
else
  echo "› database already has $COUNT plots — skipping seed"
fi
exec "$@"
