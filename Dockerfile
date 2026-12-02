FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json .npmrc ./
RUN npm ci --include=dev
COPY . .
RUN DATABASE_URL=postgresql://hermes:change-me@postgres:5432/hermes_hub?schema=public npx prisma generate
RUN npm run build
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV FONTCONFIG_FILE=/app/assets/fonts.conf
COPY assets/DejaVuSans.ttf assets/DejaVuSans-Bold.ttf /usr/share/fonts/truetype/dejavu/
COPY package*.json .npmrc ./
COPY prisma ./prisma
COPY config ./config
COPY assets ./assets
RUN DATABASE_URL=postgresql://hermes:change-me@postgres:5432/hermes_hub?schema=public npm ci --omit=dev
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/dist ./dist
CMD ["node", "dist/apps/api/src/main.js"]
