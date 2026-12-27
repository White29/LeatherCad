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
import time
import zipfile

ROOT = Path(__file__).resolve().parent
PORTABLE = ROOT / "LeatherCad-portable"
RELEASE = ROOT / "release"
VERSION = "0.0.2"
NAME = f"LeatherCad-v{VERSION}-portable-win64.zip"


def include_runtime_file(relative):
    # The application uses Tk, not Tix, and does not use Tcl's demo programs
    # or build tools. Keep Tk fonts, images, locales and encodings intact.
    parts = relative.parts
    if parts[0] == "Lib" or "__pycache__" in parts:
        return False
    if parts[0] == "tcl":
        if len(parts) >= 2 and parts[1] in ("tix8.4.3", "nmake"):
            return False
        if parts[:3] == ("tcl", "tk8.6", "demos"):
            return False
        if len(parts) == 2 and relative.suffix in (".lib", ".sh"):
            return False
        # The editor has no named-timezone feature. Tcl on Windows falls back
        # to the OS local timezone; retain UTC and fixed-offset timezone data.
        if parts[:3] == ("tcl", "tcl8.6", "tzdata"):
            return len(parts) > 3 and parts[3] in (
                "Etc", "UTC", "GMT", "UCT", "Universal", "Zulu", "Greenwich",
                "GMT+0", "GMT-0", "GMT0")
    return True


def stdlib_zip(runtime, tmp):
    existing = runtime / "python39.zip"
    if existing.is_file():
        return existing
    lib = runtime / "Lib"
    if not (lib / "encodings" / "__init__.py").is_file():
        raise FileNotFoundError("Python standard library not found")
    archive = tmp / "python39.zip"
    # Stored entries allow Python to bootstrap encodings without zlib.
    # The outer release ZIP compresses these data once during packaging.
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_STORED) as z:
        for path in sorted(lib.rglob("*")):
            if path.is_file() and "__pycache__" not in path.relative_to(lib).parts:
                z.write(path, path.relative_to(lib).as_posix())
    return archive


def smoke_test(app):
    runtime = app / "runtime"
    env = os.environ.copy()
    for name in ("PYTHONPATH", "TCL_LIBRARY", "TK_LIBRARY"):
        env.pop(name, None)
    env.update(PYTHONHOME=str(runtime), PYTHONNOUSERSITE="1",
               PYTHONDONTWRITEBYTECODE="1", LEATHERCAD_DATA_DIR=str(app))
    program = r'''
import importlib.util
import pathlib
import sys
import tkinter as tk
from tkinter import filedialog, messagebox, colorchooser
import json
import ctypes
import os
import time
from pathlib import Path

p = Path.cwd()
runtime = p / "runtime"
assert Path(sys.prefix).resolve() == runtime.resolve(), sys.prefix
assert "python39.zip" in tk.__file__, tk.__file__
root = tk.Tk()
root.withdraw()
root.attributes("-alpha", 0)
try:
    assert Path(str(root.tk.call("info", "library"))).resolve().is_relative_to(runtime.resolve())
    assert Path(str(root.tk.getvar("tk_library"))).resolve().is_relative_to(runtime.resolve())
    assert str(root.tk.call("clock", "format", 0, "-timezone", ":UTC", "-format", "%Y")) == "1970"
    assert root.tk.call("clock", "format", 0, "-format", "%Y")
    spec = importlib.util.spec_from_file_location("leathercad", p / "main.py")
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    a = m.App(root)
    assert root.title() == "LeatherCAD"
    assert Path(m.APP_ICON).resolve() == (p / "LeatherCAD-app.ico").resolve()
    # Tk does not return the path of a Windows file icon on iconbitmap().
    # Ask the native top-level window for its icon handle after mapping.
    from ctypes import wintypes
    root.deiconify()
    root.update_idletasks()
    user32 = ctypes.windll.user32
    user32.GetAncestor.argtypes = [wintypes.HWND, wintypes.UINT]
    user32.GetAncestor.restype = wintypes.HWND
    user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    user32.SendMessageW.restype = ctypes.c_ssize_t
    hwnd = user32.GetAncestor(root.winfo_id(), 2)
    assert hwnd and user32.SendMessageW(hwnd, 0x7f, 1, 0), "No native window icon"
    root.withdraw()
    a.dimensions = (20, 15)
    a.objects = [m.make_template("card", 10, 7)]
    a.selected = 0
    a.render()
    a.draw_canvas()
    assert a.stats_length.get()
    a.path = str(p / "smoke-test.lcad")
    a.save()
    assert json.loads(Path(a.path).read_text(encoding="utf-8"))["objects"]
    a.open_file(a.path)
    assert a.objects[0]["template"] == "card"
    print("Bundled Python, Tcl/Tk, editor, save and open OK")
finally:
    root.destroy()
'''
    subprocess.run([str(runtime / "python.exe"), "-B", "-c", program],
                   cwd=app, env=env, check=True, timeout=45)
    # Exercise the actual Windows launcher with a non-UI probe in the temporary
    # extracted copy, then restore the application script. No user files change.
    main = app / "main.py"
    source = main.read_bytes()
    marker = app / "launcher-smoke.txt"
    probe = '''import sys
import tkinter
from pathlib import Path
assert Path(sys.prefix).resolve() == (Path.cwd() / "runtime").resolve()
assert "python39.zip" in tkinter.__file__
assert str(tkinter.Tcl().call("info", "patchlevel"))
Path("launcher-smoke.txt").write_text("OK", encoding="utf-8")
'''
    try:
        main.write_text(probe, encoding="utf-8")
        subprocess.run([str(app / "LeatherCAD.exe")], cwd=app, env=env,
                       check=True, timeout=20)
        deadline = time.monotonic() + 15
        while not marker.is_file() and time.monotonic() < deadline:
            time.sleep(0.1)
        if not marker.is_file() or marker.read_text(encoding="utf-8") != "OK":
            raise RuntimeError("Portable launcher probe failed")
        print("LeatherCAD.exe launched bundled pythonw.exe successfully", flush=True)
    finally:
        main.write_bytes(source)


def build(check=False):
    runtime = PORTABLE / "runtime"
    for required in ("python.exe", "pythonw.exe", "python39.dll", "tcl", "DLLs"):
        if not (runtime / required).exists():
            raise FileNotFoundError(runtime / required)
    compile((ROOT / "main.py").read_bytes(), "main.py", "exec")
    csc = (Path(os.environ["WINDIR"]) / "Microsoft.NET" /
           "Framework64" / "v4.0.30319" / "csc.exe")
    RELEASE.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="portable-build-", dir=RELEASE) as tmp:
        tmp = Path(tmp)
        launcher = tmp / "LeatherCAD.exe"
        subprocess.run(
            [str(csc), "/nologo", "/target:winexe", "/platform:x64",
             "/reference:System.Windows.Forms.dll", f"/out:{launcher}",
             f"/win32icon:{ROOT / 'LeatherCAD-app.ico'}", str(ROOT / "launcher.cs")],
            check=True,
        )
        sources = {n: ROOT / n for n in ("main.py", "README.md", "LeatherCAD-app.ico")}
        sources["LeatherCAD.exe"] = launcher
        archive = tmp / NAME
        prefix = "LeatherCad-portable/"
        standard_library = stdlib_zip(runtime, tmp)
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
            for name, path in sources.items():
                z.write(path, prefix + name)
            z.write(standard_library, prefix + "runtime/python39.zip")
            for path in sorted(runtime.rglob("*")):
                relative = path.relative_to(runtime)
                if (path.is_file() and relative.as_posix() != "python39.zip"
                        and include_runtime_file(relative)):
                    z.write(path, prefix + "runtime/" + relative.as_posix())
        with zipfile.ZipFile(archive) as z:
            if z.testzip() is not None:
                raise RuntimeError("Archive failed CRC verification")
            assert z.read(prefix + "main.py") == (ROOT / "main.py").read_bytes()
            assert prefix + "runtime/pythonw.exe" in z.namelist()
            assert prefix + "runtime/python39.zip" in z.namelist()
            assert prefix + "LeatherCAD.exe" in z.namelist()
            assert z.read(prefix + "LeatherCAD-app.ico") == (ROOT / "LeatherCAD-app.ico").read_bytes()
            assert not any(n.endswith((".lcad", ".leathercad", "/settings.json",
                                       "/recent_projects.json")) for n in z.namelist())
            print(f"Verified {len(z.namelist())} files; {archive.stat().st_size} bytes", flush=True)
            test_folder = tmp / "extracted"
            started = time.perf_counter()
            z.extractall(test_folder)
            print(f"Extraction: {time.perf_counter()-started:.3f}s", flush=True)
        smoke_test(test_folder / "LeatherCad-portable")
        if not check:
            for name, path in sources.items():
                target = PORTABLE / name
                if name == "LeatherCAD.exe":
                    previous = next((f for f in PORTABLE.iterdir()
                                     if f.name.casefold() == name.casefold()), None)
                    if previous is not None and previous.name != name:
                        # NTFS is case-insensitive. Move the old spelling aside
                        # before creating the canonical executable name.
                        backup = tmp / "previous-launcher.exe"
                        previous.rename(backup)
                        try:
                            shutil.copyfile(path, target)
                        except OSError:
                            if target.exists():
                                target.unlink()
                            backup.rename(previous)
                            raise
                        continue
                shutil.copyfile(path, target)
            os.replace(archive, RELEASE / NAME)
            print(RELEASE / NAME)
        else:
            print("Check only: existing release and portable files unchanged")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    build(parser.parse_args().check)

