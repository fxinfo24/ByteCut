FROM node:24-alpine

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .

EXPOSE 5173 8795

CMD ["npm", "run", "dev:docker"]
