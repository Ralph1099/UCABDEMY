#!/bin/sh
# Instala UCABDEMY en un servidor Linux con Docker, con HTTPS y todo en contenedores.
# Uso, desde la carpeta del proyecto:  sh infra/instalar-servidor.sh
# Se puede repetir: si ya existe .env, lo respeta y solo actualiza y enciende.
set -eu
cd "$(dirname "$0")/.."

docker compose version >/dev/null 2>&1 || { echo "Falta Docker con Compose: https://docs.docker.com/engine/install/"; exit 1; }

preguntar() { # preguntar "Texto" "valor por defecto"
  if [ -n "$2" ]; then printf '%s [%s]: ' "$1" "$2" >&2; else printf '%s: ' "$1" >&2; fi
  read -r respuesta
  printf '%s' "${respuesta:-$2}"
}
secreto() { od -An -tx1 -N24 /dev/urandom | tr -d ' \n'; }
# Cambia el valor de una variable de .env, o la agrega si no está.
poner() {
  valor=$(printf '%s' "$2" | sed 's/[&|\\]/\\&/g')
  if grep -q "^$1=" .env; then sed -i "s|^$1=.*|$1=$valor|" .env; else printf '%s=%s\n' "$1" "$2" >> .env; fi
}

if [ ! -f .env ]; then
  echo "Datos del servidor. El dominio ya debe apuntar a esta máquina."
  dominio=$(preguntar "Dominio, por ejemplo ucabdemy.ejemplo.com" "")
  [ -n "$dominio" ] || { echo "El dominio es obligatorio: sin HTTPS el navegador no da acceso a la cámara ni al micrófono."; exit 1; }
  ip=$(preguntar "IP pública de esta máquina" "$(hostname -I 2>/dev/null | awk '{print $1}')")
  echo "Cuenta de correo con la que se envían los códigos y los avisos."
  smtp=$(preguntar "Servidor SMTP, por ejemplo smtp.gmail.com" "")
  puerto=$(preguntar "Puerto SMTP" "587")
  usuario=$(preguntar "Usuario SMTP" "")
  clave=$(preguntar "Contraseña SMTP" "")
  remitente=$(preguntar "Dirección que verán quienes reciban los correos" "$usuario")

  cp .env.example .env
  chmod 600 .env
  poner COMPOSE_FILE docker-compose.yml:docker-compose.prod.yml
  poner DOMINIO "$dominio"
  poner URL_WEB "https://$dominio"
  poner POSTGRES_CLAVE "$(secreto)"
  poner S3_CLAVE_SECRETA "$(secreto)"
  poner TURN_SECRETO "$(secreto)"
  poner TURN_IP_EXTERNA "$ip"
  poner STUN_URLS "stun:$dominio:3478"
  poner TURN_URLS "turn:$dominio:3478?transport=udp,turn:$dominio:3478?transport=tcp"
  poner CORREO_SERVIDOR "$smtp"
  poner CORREO_PUERTO "$puerto"
  poner CORREO_USUARIO "$usuario"
  poner CORREO_CLAVE "'$clave'"
  poner CORREO_REMITENTE "UCABDEMY <$remitente>"
  echo "Se guardó la configuración en .env. Cópiala en un lugar seguro: tiene las contraseñas del sistema."
fi

echo "Construyendo y encendiendo. La primera vez tarda varios minutos."
docker compose up -d --build --wait
docker compose exec -T api npm run --silent bd:semilla
docker compose exec -T api npm run --silent modelos
docker compose exec -T postgres psql -U ucabdemy -d ucabdemy -Atc "SELECT 1 FROM usuarios WHERE rol = 'administrador' LIMIT 1" | grep -q 1 || {
  echo "Crea la primera cuenta de administración."
  docker compose exec api npm run --silent crear-admin
}
echo "Listo: https://$(grep '^DOMINIO=' .env | cut -d= -f2)"
