FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --no-audit --no-fund
COPY . .
EXPOSE 3000
# "dev" mode lets you log in from a normal browser (DEV_FAKE_TG_ID). Set APP_MODE=prod for real use.
CMD ["sh", "-c", "if [ \"$APP_MODE\" = \"prod\" ]; then npm run build && npm start; else npm run dev; fi"]
