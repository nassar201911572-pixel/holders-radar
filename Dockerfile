FROM node:22-alpine
RUN apk add --no-cache imagemagick imagemagick-jpeg font-dejavu
WORKDIR /app
COPY . .
RUN node --test
CMD ["node","server.js"]
