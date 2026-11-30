FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run lint
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/dist ./dist
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/server.mjs ./server.mjs
COPY --from=build /app/server-seo-audit.mjs ./server-seo-audit.mjs
COPY --from=build /app/privacy-consent.mjs ./privacy-consent.mjs
COPY --from=build /app/server-elynea-files.mjs ./server-elynea-files.mjs
COPY --from=build /app/server-shop.mjs ./server-shop.mjs
COPY --from=build /app/src/config/offers.js ./src/config/offers.js
# Pièces jointes Elynea : gardées sur le serveur, hors de l'image (voir docs/site-2027-nouveau.md)
ENV ELYNEA_FILES_DIR=/app/data/elynea-fichiers
VOLUME ["/app/data"]
EXPOSE 8080
CMD ["node", "server.mjs"]
