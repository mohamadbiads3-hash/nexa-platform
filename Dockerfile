FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY . .
ENV PORT=8000 HOST=0.0.0.0
EXPOSE 8000
CMD ["node", "start-server.js"]
