# SPDX-License-Identifier: GPL-3.0-or-later
# Development image. A production nginx image comes in milestone M7.
FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]
