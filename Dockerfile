FROM node:20-alpine

WORKDIR /app

# Install dependencies first for better layer caching
COPY package*.json ./
RUN npm install --omit=dev

# Copy the rest of the source
COPY . .

ENV PORT=8787
EXPOSE 8787

CMD ["npm", "start"]
