FROM node:22.13.1-alpine

WORKDIR /app

EXPOSE 4200

CMD ["ng", "serve", "--host", "0.0.0.0", "--port", "4200", "--poll", "1000", "--live-reload", "--watch", "--hmr"]
