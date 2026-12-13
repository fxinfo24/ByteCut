FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

RUN mkdir -p /app/.bytecut && chown -R node:node /app

USER node

EXPOSE 5173 8795

CMD ["npm", "run", "dev:docker"]
