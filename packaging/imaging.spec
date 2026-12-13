from pathlib import Path
from PyInstaller.utils.hooks import collect_all
root = Path(SPECPATH).parent
datas, binaries, hidden = collect_all('pillow_heif')
a = Analysis([str(root/'server/src/imaging.py')], pathex=[], binaries=binaries, datas=datas,
             hiddenimports=hidden+['PIL.JpegImagePlugin','PIL.PngImagePlugin','PIL.TiffImagePlugin','PIL.WebPImagePlugin'],
             excludes=['tkinter','numpy','scipy','librosa'])
pyz = PYZ(a.pure)
exe = EXE(pyz,a.scripts,[],exclude_binaries=True,name='gaudo-imaging',console=True)
coll = COLLECT(exe,a.binaries,a.datas,name='gaudo-imaging')
