#!/usr/bin/env bash
# Resident Ming-Image-0.2-Design-Layer server (run under spark_gpu_unit.py --no-restore).
set -u
P2=~/mls-demo
rm -f $P2/logs/layer.stop $P2/logs/layer_server_ready.json
sync; echo 3 | sudo -n tee /proc/sys/vm/drop_caches >/dev/null
exec choom -n 1000 -- ~/ming-demo/.venv/bin/python $P2/serve_layer.py
