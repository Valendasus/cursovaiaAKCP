FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY deploy/mongo-driver/package.json deploy/mongo-driver/index.js ./deploy/mongo-driver/
RUN npm install --prefix deploy/mongo-driver --omit=dev --no-audit --no-fund
COPY src ./src
USER node
ENV HOST=0.0.0.0
EXPOSE 8080
CMD ["node", "src/main.js", "gateway"]
