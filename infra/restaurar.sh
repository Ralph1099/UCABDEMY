#!/bin/sh
# Vuelve al estado de un respaldo. Reemplaza la base de datos y los archivos que haya ahora.
# Uso, desde la carpeta del proyecto:  sh infra/restaurar.sh respaldos/2026-12-24-030000
set -eu
cd "$(dirname "$0")/.."

carpeta=${1:-}
[ -f "$carpeta/base.dump" ] && [ -f "$carpeta/archivos.tar.gz" ] || { echo "Indica la carpeta de un respaldo, por ejemplo: sh infra/restaurar.sh respaldos/2026-12-24-030000"; exit 1; }

printf 'Se borran la base de datos y los archivos actuales, y quedan los de %s.\nEscribe «restaurar» para continuar: ' "$carpeta"
read -r respuesta
[ "$respuesta" = "restaurar" ] || { echo "No se cambió nada."; exit 1; }

# En desarrollo la API, el trabajador y la web no están en Docker: hay que cerrarlos a mano antes de empezar.
servicios=$(docker compose config --services | grep -E '^(api|trabajador|web)$' || true)
# shellcheck disable=SC2086
[ -z "$servicios" ] || docker compose stop $servicios
docker compose up -d --wait postgres almacen

echo "Base de datos"
docker compose exec -T postgres dropdb --force --if-exists -U ucabdemy ucabdemy
docker compose exec -T postgres createdb -U ucabdemy ucabdemy
docker compose exec -T postgres pg_restore -U ucabdemy -d ucabdemy --exit-on-error < "$carpeta/base.dump"

echo "Archivos"
almacen=$(docker compose ps -aq almacen)
imagen=$(docker inspect -f '{{.Config.Image}}' "$almacen")
docker compose stop almacen
docker run --rm -i --volumes-from "$almacen" --entrypoint sh "$imagen" -c 'find /data -mindepth 1 -delete && tar -xzf - -C /data' < "$carpeta/archivos.tar.gz"

docker compose up -d --wait
echo "Listo. El sistema quedó como estaba en $carpeta."
