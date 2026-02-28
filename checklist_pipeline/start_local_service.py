#!/usr/bin/env python3
import time

from moondream_station.core.config import ConfigManager
from moondream_station.core.manifest import ManifestManager
from moondream_station.core.models import ModelManager
from moondream_station.core.service import ServiceManager


cfg = ConfigManager()
manifest = ManifestManager(cfg)
manifest.load_manifest(
    cfg.get(
        "last_manifest_source",
        "https://m87-md-prod-assets.s3.us-west-2.amazonaws.com/station/mds2/production_manifest.json",
    )
)
models = ModelManager(cfg, manifest)
model = cfg.get("current_model") or manifest.get_available_default_model()
if model:
    models.switch_model(model)
service = ServiceManager(cfg, manifest)
port = cfg.get("service_port", 2021)
ok = service.start(model, port)
print(f"START_OK={ok} PORT={port} MODEL={model}", flush=True)
if not ok:
    raise SystemExit(1)
while True:
    time.sleep(10)
