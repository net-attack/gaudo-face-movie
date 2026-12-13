"""Offline original-photo mosaic renderer, packaged with Pillow and libheif."""
import io
import json
import sys
import zipfile
from pathlib import Path
from PIL import Image, ImageOps
import pillow_heif

pillow_heif.register_heif_opener()
Image.MAX_IMAGE_PIXELS = 120_000_000

def unpack_original(data):
    maximum = 256 * 1024 * 1024
    supported = {'.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.avif', '.tif', '.tiff', '.bmp', '.gif'}
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 256:
            raise ValueError('The NAS original archive contains too many entries.')
        images = [entry for entry in entries if not entry.is_dir() and '__MACOSX' not in Path(entry.filename).parts and not Path(entry.filename).name.startswith('._') and Path(entry.filename).suffix.lower() in supported]
        if len(images) != 1:
            raise ValueError('The NAS download must contain exactly one supported photo. Camera RAW files are excluded.')
        entry = images[0]
        if entry.file_size > maximum or entry.flag_bits & 1:
            raise ValueError('The NAS original archive is too large or encrypted.')
        with archive.open(entry) as stream:
            original = stream.read(maximum + 1)
        if len(original) > maximum:
            raise ValueError('The NAS original exceeds the supported size limit.')
        with Image.open(io.BytesIO(original)) as image:
            if image.width * image.height > 120_000_000:
                raise ValueError('The NAS original exceeds the supported pixel limit.')
        return original

def encode_limited(image, path, format_name, maximum):
    if format_name not in ('heic', 'jpeg') or not 1_000_000 <= maximum <= 500_000_000:
        raise ValueError('Invalid mosaic export format or size limit.')
    fmt = 'HEIF' if format_name == 'heic' else 'JPEG'
    def encoded(quality):
        data = io.BytesIO()
        options = {'quality': quality}
        if fmt == 'JPEG':
            options.update(subsampling=0)
        else:
            options.update(enc_params={'preset': 'fast'})
        image.save(data, format=fmt, **options)
        return data.getvalue()
    # Never reduce the requested output dimensions to hide a file-size failure.
    data = encoded(95)
    quality = 95
    if len(data) > maximum:
        low, high, best = 10, 94, None
        while low <= high:
            value = (low + high) // 2
            candidate = encoded(value)
            if len(candidate) <= maximum:
                best, quality, low = candidate, value, value + 1
            else:
                high = value - 1
        if best is None:
            raise ValueError('This pixel size cannot fit the size limit at usable quality. Increase the limit or lower the pixel size.')
        data = best
    Path(path).write_bytes(data)
    return {'bytes': len(data), 'quality': quality, 'width': image.width, 'height': image.height, 'format': format_name}

def worker(directory):
    plan = json.loads(sys.stdin.buffer.readline())
    width, height = plan['width'], plan['height']
    if not (64 <= width <= 16000 and 64 <= height <= 16000 and width * height <= 80_000_000):
        raise ValueError('Mosaic dimensions exceed the supported 80 megapixel canvas.')
    canvas = Image.new('RGB', (width, height), '#202020')
    sources = {}
    for tile in plan['tiles']:
        if min(tile['x'], tile['y']) < 0 or min(tile['w'], tile['h']) < 1 or tile['x'] + tile['w'] > width or tile['y'] + tile['h'] > height:
            raise ValueError('Invalid mosaic tile coordinates.')
        sources.setdefault(str(tile['source']), []).append(tile)
    completed = set()
    print(json.dumps({'ready': True}), flush=True)
    for line in sys.stdin.buffer:
        request = json.loads(line)
        if request['action'] == 'finish':
            if completed != set(sources):
                raise ValueError('Some original photos have not been rendered yet.')
            result = encode_limited(canvas, Path(directory)/'mosaic.result', plan['format'], plan['max_bytes'])
            print(json.dumps(result), flush=True)
            return
        source, length = str(request['source']), request['length']
        if source not in sources or not 0 < length <= 256 * 1024 * 1024:
            raise ValueError('Invalid original photo upload.')
        payload = sys.stdin.buffer.read(length)
        if len(payload) != length:
            raise ValueError('Incomplete original photo upload.')
        try:
            with Image.open(io.BytesIO(payload)) as image:
                original = ImageOps.exif_transpose(image).convert('RGB')
            scaled = {}
            for tile in sources[source]:
                size = (tile['w'], tile['h'])
                if size not in scaled:
                    scaled[size] = ImageOps.fit(original, size, method=Image.Resampling.LANCZOS)
                canvas.paste(scaled[size], (tile['x'], tile['y']))
            original.close()
            for image in scaled.values():
                image.close()
            completed.add(source)
            print(json.dumps({'rendered': source}), flush=True)
        except Exception as error:
            print(json.dumps({'error': 'The NAS original could not be decoded: ' + type(error).__name__}), flush=True)

if __name__ == '__main__':
    try:
        if sys.argv[1] == '--unpack-original':
            sys.stdout.buffer.write(unpack_original(sys.stdin.buffer.read()))
        elif sys.argv[1] == '--decode':
            with Image.open(io.BytesIO(sys.stdin.buffer.read())) as source:
                image = ImageOps.exif_transpose(source).convert('RGB')
            image.save(sys.stdout.buffer, format='PNG')
        else:
            worker(sys.argv[1])
    except Exception as error:
        print(json.dumps({'error': str(error)}), flush=True)
        sys.exit(1)
