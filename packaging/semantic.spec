from pathlib import Path
from PyInstaller.utils.hooks import collect_all
root = Path(SPECPATH).parent
datas, binaries, hidden = [], [], []
for package in ('faster_whisper','ctranslate2','onnxruntime','tokenizers','huggingface_hub','av','safetensors','shazamio','shazamio_core'):
    data, binary, imports = collect_all(package)
    datas += data
    binaries += binary
    hidden += imports
# The basic app and music analyzer do not load these models or start this worker.
a = Analysis([str(root/'server/src/semantic.py')], pathex=[], binaries=binaries, datas=datas,
             hiddenimports=hidden+['PIL.JpegImagePlugin','PIL.PngImagePlugin','PIL.TiffImagePlugin','PIL.WebPImagePlugin'],
             excludes=['torch','transformers','librosa','numba','llvmlite','scipy','sklearn','matplotlib','IPython','pytest','tkinter'])
pyz = PYZ(a.pure)
exe = EXE(pyz,a.scripts,[],exclude_binaries=True,name='gaudo-semantic',console=True)
coll = COLLECT(exe,a.binaries,a.datas,name='gaudo-semantic')
