"""Assemble a portable archive from native Rust and PyInstaller builds."""
from pathlib import Path
import hashlib
import importlib.metadata
import json
import os
import platform as host_platform
import shutil
import subprocess
import sys
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)
windows = sys.platform == 'win32'
ext = '.exe' if windows else ''
platform = {
    ('win32', 'amd64'): 'windows-x64',
    ('linux', 'x86_64'): 'linux-x86_64',
    ('darwin', 'arm64'): 'macos-arm64',
}.get((sys.platform, host_platform.machine().lower()))
if platform is None:
    raise SystemExit(f'Unsupported platform: {sys.platform}/{host_platform.machine()}')
output = ROOT/'dist'
stage = output/f'gaudo-{platform}'
if stage.exists():
    shutil.rmtree(stage)
stage.mkdir(parents=True)
target = 'x86_64-pc-windows-msvc/release' if windows else 'release'
shutil.copy2(ROOT/f'server/target/{target}/gaudo{ext}', stage/f'gaudo{ext}')
if windows:
    import pefile
    binary = pefile.PE(str(stage/'gaudo.exe'))
    imports = [entry.dll.decode().lower() for entry in binary.DIRECTORY_ENTRY_IMPORT]
    assert not any(dll.startswith(('vcruntime', 'msvcp')) for dll in imports), imports
    binary.close()
# PyInstaller's macOS bundles contain framework/library symlinks.
shutil.copytree(ROOT/'dist/gaudo-analyzer', stage/'runtime', symlinks=not windows)
shutil.copytree(ROOT/'dist/gaudo-imaging', stage/'runtime/imaging', symlinks=not windows)
shutil.copytree(ROOT/'dist/gaudo-semantic', stage/'runtime/semantic', symlinks=not windows)
import imageio_ffmpeg
ffmpeg = stage/f'runtime/ffmpeg{ext}'
shutil.copy2(imageio_ffmpeg.get_ffmpeg_exe(), ffmpeg)
ffmpeg.chmod(0o755)
shutil.copy2(ROOT/'packaging/README.txt', stage/'README.txt')
licenses = stage/'licenses'
licenses.mkdir()
shutil.copy2(ROOT/'packaging/FFmpeg-GPL-3.txt', licenses/'FFmpeg-GPL-3.txt')
shutil.copy2(ROOT/'packaging/AI-MODELS.txt', licenses/'AI-MODELS.txt')
shutil.copy2(ROOT/'LICENSE', licenses/'Gaudo-GPL-3.0.txt')
shutil.copy2(ROOT/'THIRD_PARTY_NOTICES.md', licenses/'THIRD_PARTY_NOTICES.md')
for file in ('models/LICENSE', 'models/exifr-LICENSE', 'models/tensorflowjs-LICENSE'):
    target = 'face-api-LICENSE' if file == 'models/LICENSE' else Path(file).name
    shutil.copy2(ROOT/file, licenses/target)
# Include distribution metadata and license files of the isolated build environment.
packages = []
for dist in importlib.metadata.distributions():
    name = dist.metadata['Name']
    packages.append(f'{name}=={dist.version}')
    for file in dist.files or []:
        if 'license' in str(file).lower() or 'copying' in str(file).lower():
            source = Path(dist.locate_file(file))
            if source.is_file():
                target = licenses/'python'/name/str(file).replace('..', '_')
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)
(licenses/'python-packages.txt').write_text('\n'.join(sorted(packages)), encoding='utf-8')
metadata = json.loads(subprocess.check_output(['cargo', 'metadata', '--manifest-path', 'server/Cargo.toml', '--format-version', '1']))
for package in metadata['packages']:
    folder = Path(package['manifest_path']).parent
    for source in folder.iterdir():
        if source.is_file() and source.name.lower().startswith(('license', 'copying', 'notice')):
            target = licenses/'rust'/f"{package['name']}-{package['version']}"/source.name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
(licenses/'FFmpeg.txt').write_text(subprocess.check_output([str(ffmpeg), '-L'], stderr=subprocess.STDOUT).decode(errors='replace') + '''
FFmpeg is a separate executable used for encoding and decoding.
Binary provider: imageio-ffmpeg 0.6.0 (see Python package notices).
Upstream binary provenance and build scripts:
https://github.com/imageio/imageio-binaries/tree/master/ffmpeg
FFmpeg source: https://ffmpeg.org/download.html
Linux binary provider and matching source builds: https://johnvansickle.com/ffmpeg/
Windows binary provider and source/build information: https://www.gyan.dev/ffmpeg/builds/
''', encoding='utf-8')
if windows:
    archive = output/f'{stage.name}-portable.zip'
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED, strict_timestamps=False) as z:
        for path in stage.rglob('*'):
            if path.is_file():
                z.write(path, path.relative_to(output))
else:
    archive = output/f'{stage.name}-portable.tar.gz'
    with tarfile.open(archive, 'w:gz') as tar:
        tar.add(stage, arcname=stage.name)
digest = hashlib.file_digest(archive.open('rb'), 'sha256').hexdigest()
archive.with_name(archive.name+'.sha256').write_text(f'{digest}  {archive.name}\n')
print(archive)
