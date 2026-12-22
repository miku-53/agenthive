FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY web ./web
COPY data ./data
ENV NODE_ENV=production
ENV PORT=3210
EXPOSE 3210
CMD ["node", "server/index.js"]
