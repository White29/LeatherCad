r"""Build the portable Windows release, without a standalone EXE.

Run: LeatherCad-portable\runtime\python.exe build_portable.py
Use --check to test packaging without changing the existing release.
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
PORTABLE = ROOT / "LeatherCad-portable"
RELEASE = ROOT / "release"
VERSION = "0.0.2"
NAME = f"LeatherCad-v{VERSION}-portable-win64.zip"


def build(check=False):
    runtime = PORTABLE / "runtime"
    for required in ("pythonw.exe", "python39.dll", "tcl", "Lib", "DLLs"):
        if not (runtime / required).exists():
            raise FileNotFoundError(runtime / required)
    compile((ROOT / "main.py").read_bytes(), "main.py", "exec")
    csc = (Path(os.environ["WINDIR"]) / "Microsoft.NET" /
           "Framework64" / "v4.0.30319" / "csc.exe")
    RELEASE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="portable-build-", dir=RELEASE) as tmp:
        tmp = Path(tmp)
        launcher = tmp / "LeatherCad.exe"
        subprocess.run(
            [str(csc), "/nologo", "/target:winexe", "/platform:x64",
             "/reference:System.Windows.Forms.dll", f"/out:{launcher}",
             f"/win32icon:{ROOT / 'LeatherCad.ico'}", str(ROOT / "launcher.cs")],
            check=True,
        )
        sources = {n: ROOT / n for n in ("main.py", "README.md", "LeatherCad.ico")}
        sources["LeatherCad.exe"] = launcher
        archive = tmp / NAME
        prefix = "LeatherCad-portable/"
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for name, path in sources.items():
                z.write(path, prefix + name)
            for path in sorted(runtime.rglob("*")):
                if path.is_file():
                    z.write(path, prefix + path.relative_to(PORTABLE).as_posix())
        with zipfile.ZipFile(archive) as z:
            if z.testzip() is not None:
                raise RuntimeError("Archive failed CRC verification")
            assert z.read(prefix + "main.py") == (ROOT / "main.py").read_bytes()
            assert prefix + "runtime/pythonw.exe" in z.namelist()
            assert prefix + "LeatherCad.exe" in z.namelist()
            assert not any(n.endswith((".lcad", ".leathercad", "/settings.json",
                                       "/recent_projects.json")) for n in z.namelist())
            print(f"Verified {len(z.namelist())} files; {archive.stat().st_size} bytes")
        if not check:
            for name, path in sources.items():
                shutil.copyfile(path, PORTABLE / name)
            os.replace(archive, RELEASE / NAME)
            print(RELEASE / NAME)
        else:
            print("Check only: existing release and portable files unchanged")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    build(parser.parse_args().check)

