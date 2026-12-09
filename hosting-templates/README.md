# Universal Hosting Templates (Travel-OS)

This folder contains ready-to-use deployment configurations generated for your Travel-OS website:

- `nginx/travel-os.conf`: Nginx reverse proxy -> `127.0.0.1:4321` with zero proxy caching on `/api/*`, `/admin`, `/pay`, `/voucher`, `/.well-known/travel-os.json`.
- `vps/ecosystem.config.cjs` & `vps/travel-os.service`: PM2 and systemd definitions to run `dist/server/entry.mjs` on `127.0.0.1:4321`.
- `docker/Dockerfile`, `docker/docker-compose.yml`, `docker/.dockerignore`: Containerized Node 24 production build with persistent `./data` volume.
- `apache-php/.htaccess` & `apache-php/index.php`: Shared-hosting Apache + PHP bridge forwarding dynamic routes cleanly to `127.0.0.1:4321` without stripping cookies or `CDN-Cache-Control: no-store`.

Re-generate or add missing templates any time from your project root:

```bash
npx travel-os hosting-init
```
