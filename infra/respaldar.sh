#!/bin/sh
# Copia la base de datos, los archivos y la configuración en respaldos/FECHA-HORA.
# Uso, desde la carpeta del proyecto:  sh infra/respaldar.sh
# Los videos y documentos no se pueden abrir mientras se copian. Conviene hacerlo de madrugada.
set -eu
cd "$(dirname "$0")/.."

carpeta="respaldos/$(date +%Y-%m-%d-%H%M%S)"
mkdir -p "$carpeta"
chmod 700 respaldos "$carpeta"

almacen=$(docker compose ps -aq almacen)
[ -n "$almacen" ] || { echo "Los servicios de UCABDEMY no están instalados en esta máquina."; exit 1; }
imagen=$(docker inspect -f '{{.Config.Image}}' "$almacen")

echo "Base de datos"
docker compose exec -T postgres pg_dump -U ucabdemy -d ucabdemy -Fc > "$carpeta/base.dump"

echo "Archivos"
docker compose stop almacen
# Si la copia falla o se interrumpe, el almacenamiento se vuelve a encender igual.
trap 'docker compose up -d --wait almacen' EXIT
docker run --rm --volumes-from "$almacen" --entrypoint tar "$imagen" -czf - -C /data . > "$carpeta/archivos.tar.gz"
trap - EXIT
docker compose up -d --wait almacen

cp .env "$carpeta/env"
chmod 600 "$carpeta"/*
echo "Respaldo guardado en $carpeta ($(du -sh "$carpeta" | cut -f1)). Cópialo a otra máquina."
