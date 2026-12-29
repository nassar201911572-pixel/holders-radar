FROM node:22-alpine
RUN apk add --no-cache imagemagick imagemagick-jpeg font-dejavu ffmpeg
WORKDIR /app
COPY . .
RUN sh build-film.sh && node --test
CMD ["node","server.js"]
