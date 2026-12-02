from pathlib import Path
from shutil import copy2

Import("env")


def publish_wokwi_firmware(target, source, env):
    build_dir = Path(env.subst("$BUILD_DIR"))
    program_name = env.subst("$PROGNAME")
    firmware_dir = Path(env.subst("$PROJECT_DIR")) / "Sensing" / "firmware"
    firmware_dir.mkdir(parents=True, exist_ok=True)

    for suffix in (".bin", ".elf"):
        name = program_name + suffix
        copy2(build_dir / name, firmware_dir / ("firmware" + suffix))


env.AddPostAction("buildprog", publish_wokwi_firmware)
