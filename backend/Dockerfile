FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json ./
# Use npm install (no lockfile yet) — for production lock the versions.
RUN npm install --omit=optional

FROM node:22-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
RUN mkdir -p /data/uploads
EXPOSE 4000
CMD ["node", "dist/index.js"]
