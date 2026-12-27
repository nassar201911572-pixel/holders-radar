FROM alpine:3.22
RUN apk add --no-cache python3 py3-pillow font-dejavu tzdata
WORKDIR /app
COPY . .
CMD ["python3","app.py"]
