FROM node:25-alpine AS base

WORKDIR /app/client

COPY client/package.json client/package-lock.json ./

RUN node -v && npm -v

RUN npm install

COPY client/ ./

EXPOSE 4200

CMD ["ng", "serve", "--host", "0.0.0.0", "--port", "4200", "--poll", "1000", "--live-reload", "--watch", "--hmr"]
