# Travel-OS — Official Public Installer & Hosting Kits (v3.10.0)

[Español](#espanol) · [English](#english)

---

<a id="espanol"></a>
## Español

**Travel-OS** es el motor de software para webs de agencias de viajes y tour operadores (venta directa sin comisiones por reserva, Studio completo y visibilidad para asistentes de IA).

Este repositorio público contiene **únicamente**:
- El instalador oficial `create-travel-os` (sin el código fuente privado del motor).
- Plantillas universales de despliegue (`hosting-templates/`: Nginx + PM2/systemd, Docker y puente Apache + PHP).

> Los paquetes firmados `@repunto/travel-os` (`.tgz`, `SHA256SUMS.sig`) y el código fuente completo de **Compra Perpetua** se descargan de forma autenticada desde **https://travelos.repunto.com/api/releases/...**.

### 1. Obtén tu licencia o token de compra
1. Entra a **https://travelos.repunto.com/comprar** (Licencia Mensual `$20 USD/mes` o Compra del Motor `$5,000 USD` pago único; acepta tarjeta, PayPal, transferencia o efectivo).
2. Al confirmarse el pago recibirás tu clave oficial (`tdl-...` o `TOS-...`).

### 2. Crea tu proyecto nuevo en segundos

```bash
git clone https://github.com/repunto/travel-os-releases.git travel-os-installer
node travel-os-installer/create-travel-os/bin/create.mjs mi-agencia --yes \
  --name="Agencia Ejemplo" \
  --domain="https://agencia-ejemplo.com" \
  --license-key="TU_CLAVE_O_TOKEN"

cd mi-agencia
npm install
npm run build
npx travel-os doctor
npx travel-os smoke
```

### 3. Actualizaciones firmadas

Dentro de cualquier proyecto existente:

```bash
npx travel-os update --full --license-key="TU_CLAVE_O_TOKEN"
```

La CLI verifica la firma **Ed25519** (`SHA256SUMS.sig`) y el hash **SHA-256** antes de tocar archivos. Tu diseño (`src/pages`), tu contenido (`src/content`) y tu `repunto.config.ts` nunca se sobrescriben.

### 4. Despliegue en cualquier hosting

Todo proyecto generado incluye la carpeta `deploy/` (también regenerable con `npx travel-os hosting-init`):
- `deploy/nginx/travel-os.conf`: proxy inverso listo para VPS Linux.
- `deploy/vps/`: `ecosystem.config.cjs` (PM2) y `travel-os.service` (systemd).
- `deploy/docker/`: `Dockerfile` y `docker-compose.yml` (Node 24 Alpine).
- `deploy/apache-php/`: `.htaccess` y puente `index.php` para hostings compartidos cPanel/Apache.

---

<a id="english"></a>
## English

**Travel-OS** is the direct-booking engine for travel agencies and tour operators (zero booking commission, built-in Studio admin, and AI-ready catalog/APIs).

This public repository hosts **only**:
- The official `create-travel-os` project scaffolder (without proprietary kernel source files).
- Universal hosting templates (`hosting-templates/`: Nginx + PM2/systemd, Docker, and Apache + PHP bridge).

> Signed `@repunto/travel-os` packages (`.tgz`, `SHA256SUMS.sig`) and Perpetual Buyout source archives are served exclusively through authenticated Console endpoints at **https://travelos.repunto.com/api/releases/...**.

### 1. Get your license key or download token
1. Visit **https://travelos.repunto.com/comprar** (Monthly License `$20 USD/mo` or Perpetual Engine Buyout `$5,000 USD` one-time; supports card, PayPal, bank transfer, or cash validation).
2. Copy the issued credential (`tdl-...` or `TOS-...`).

### 2. Scaffold your project

```bash
git clone https://github.com/repunto/travel-os-releases.git travel-os-installer
node travel-os-installer/create-travel-os/bin/create.mjs my-agency --yes \
  --name="Sample Agency" \
  --domain="https://agency.example.com" \
  --license-key="YOUR_KEY_OR_TOKEN"

cd my-agency
npm install
npm run build
npx travel-os doctor
npx travel-os smoke
```

### 3. Signed updates & universal hosting
- Run `npx travel-os update --full --license-key="YOUR_KEY_OR_TOKEN"` to verify Ed25519 + SHA-256 signatures cleanly before installing updates.
- Ready-to-use deployment files live in `deploy/` (or run `npx travel-os hosting-init`): Nginx, PM2, systemd, Docker Compose, and Apache+PHP shared-hosting bridge.
