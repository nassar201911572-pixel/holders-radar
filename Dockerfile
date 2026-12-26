FROM node:22-alpine
WORKDIR /app
COPY . .
RUN node --test
CMD ["node","server.js"]
