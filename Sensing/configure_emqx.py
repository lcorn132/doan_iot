import json
from pathlib import Path

Import("env")

broker_dir = Path(env.subst("$PROJECT_DIR")) / "Network" / "mqtt"
broker = json.loads((broker_dir / "emqx.json").read_text(encoding="utf-8-sig"))
profile_path = broker_dir / "emqx.local.json"
profile = json.loads(profile_path.read_text(encoding="utf-8-sig")) if profile_path.exists() else {}

def c_string(value):
    return '"' + "".join(f"\\x{byte:02x}" for byte in value.encode("utf-8")) + '"'

definitions = {
    "MQTT_HOST": c_string(broker["host"]),
    "MQTT_PORT": str(int(broker["port"])),
    "MQTT_USERNAME": c_string(profile.get("username", "")),
    "MQTT_PASSWORD": c_string(profile.get("password", "")),
    "MQTT_CA_CERT": c_string((broker_dir / "emqxsl-ca.crt").read_text(encoding="ascii")),
}
build_dir = Path(env.subst("$BUILD_DIR"))
build_dir.mkdir(parents=True, exist_ok=True)
header = build_dir / "emqx_runtime.h"
content = "".join(f"#define {name} {value}\n" for name, value in definitions.items())
if not header.exists() or header.read_text(encoding="ascii") != content:
    header.write_text(content, encoding="ascii")
env.Append(CPPPATH=[str(build_dir)])
