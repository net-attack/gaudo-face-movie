from pathlib import Path
from PyInstaller.utils.hooks import collect_all

root = Path(SPECPATH).parent

datas, binaries, hiddenimports = [], [], []
for package in ('librosa', 'numba', 'llvmlite', 'scipy', 'sklearn', 'soundfile', 'soxr'):
    data, binary, hidden = collect_all(package)
    datas += data
    binaries += binary
    hiddenimports += hidden

a = Analysis([str(root/'server/src/beats.py')], pathex=[], binaries=binaries, datas=datas,
             hiddenimports=hiddenimports, hookspath=[], hooksconfig={},
             module_collection_mode={'librosa': 'py', 'numba': 'py'},
             excludes=['torch', 'matplotlib', 'IPython', 'pytest', 'tkinter'])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='gaudo-analyzer',
          console=True)
coll = COLLECT(exe, a.binaries, a.datas, name='gaudo-analyzer')
